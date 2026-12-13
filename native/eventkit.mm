#define NAPI_VERSION 8
#include <node_api.h>
#import <Foundation/Foundation.h>
#import <EventKit/EventKit.h>

// The EventKit store and all its objects stay on the worker side. Only JSON crosses into JS.
struct Query {
  napi_async_work work;
  napi_deferred promise;
  NSString *input;
  NSData *output;
  NSString *error;
};

static NSArray *readItems(NSDictionary *args, NSString **failure) {
  if (![[NSBundle mainBundle] objectForInfoDictionaryKey:@"NSCalendarsFullAccessUsageDescription"] ||
      ![[NSBundle mainBundle] objectForInfoDictionaryKey:@"NSRemindersFullAccessUsageDescription"]) {
    *failure = @"Launch Meshwork with pnpm dev:apple to enable system access.";
    return nil;
  }
  BOOL events = [args[@"kind"] isEqual:@"events"];
  EKEntityType type = events ? EKEntityTypeEvent : EKEntityTypeReminder;
  EKEventStore *store = [EKEventStore new];
  EKAuthorizationStatus status = [EKEventStore authorizationStatusForEntityType:type];
  if ([args[@"connect"] boolValue] && status == EKAuthorizationStatusNotDetermined) {
    dispatch_semaphore_t ready = dispatch_semaphore_create(0);
    EKEventStoreRequestAccessCompletionHandler callback = ^(BOOL granted, NSError *error) {
      dispatch_semaphore_signal(ready);
    };
    if (events) [store requestFullAccessToEventsWithCompletion:callback];
    else [store requestFullAccessToRemindersWithCompletion:callback];
    if (dispatch_semaphore_wait(ready,dispatch_time(DISPATCH_TIME_NOW,90*NSEC_PER_SEC))) {
      *failure = @"Access request timed out. Reconnect to try again.";
      return nil;
    }
    status = [EKEventStore authorizationStatusForEntityType:type];
  }
  if (status != EKAuthorizationStatusFullAccess) {
    *failure = @"Access unavailable. Check Meshwork in System Settings → Privacy & Security.";
    return nil;
  }

  NSMutableArray *result = [NSMutableArray array];
  if ([args[@"connect"] boolValue]) {
    for (EKCalendar *cal in [store calendarsForEntityType:type]) {
      [result addObject:@{@"id":cal.calendarIdentifier,@"title":cal.title ?: @"Untitled",
                          @"account":cal.source.title ?: @""}];
    }
    return result;
  }
  EKCalendar *cal = [store calendarWithIdentifier:args[@"calendar"]];
  if (!cal || ![[store calendarsForEntityType:type] containsObject:cal]) {
    *failure = @"Source unavailable. Select another calendar or list.";
    return nil;
  }
  NSCalendar *local = [[NSCalendar alloc] initWithCalendarIdentifier:NSCalendarIdentifierGregorian];
  local.timeZone = [NSTimeZone localTimeZone];
  NSDateFormatter *date = [NSDateFormatter new];
  date.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
  date.timeZone = local.timeZone;
  date.dateFormat = @"yyyy-MM-dd";
  NSDate *start = [date dateFromString:args[@"day"]];
  if (!start) { *failure = @"Invalid date."; return nil; }
  NSString *source = [NSString stringWithFormat:@"%@ · %@",cal.source.title ?: @"Apple",cal.title ?: @"Untitled"];
  NSDate *end = [local dateByAddingUnit:NSCalendarUnitDay value:1 toDate:start options:0];
  date.dateFormat = @"HH:mm";
  if (events) {
    NSPredicate *predicate = [store predicateForEventsWithStartDate:start endDate:end calendars:@[cal]];
    for (EKEvent *event in [store eventsMatchingPredicate:predicate]) {
      if (event.status == EKEventStatusCanceled || !event.startDate || !event.endDate) continue;
      NSString *key = event.calendarItemExternalIdentifier ?: event.calendarItemIdentifier;
      if (event.hasRecurrenceRules || event.isDetached) {
        key = [key stringByAppendingFormat:@"-%.0f",(event.occurrenceDate ?: event.startDate).timeIntervalSince1970];
      }
      NSString *from = [event.startDate compare:start] == NSOrderedAscending ? @"00:00" : [date stringFromDate:event.startDate];
      NSString *to = [event.endDate compare:end] == NSOrderedAscending ? [date stringFromDate:event.endDate] : @"24:00";
      [result addObject:@{@"id":key,@"title":event.title ?: @"Untitled",
                          @"source":source,@"time":event.allDay ? @"All day" : [NSString stringWithFormat:@"%@ – %@",from,to]}];
    }
  } else {
    NSPredicate *predicate = [store predicateForIncompleteRemindersWithDueDateStarting:start ending:end calendars:@[cal]];
    dispatch_semaphore_t ready = dispatch_semaphore_create(0);
    __block NSArray *reminders;
    [store fetchRemindersMatchingPredicate:predicate completion:^(NSArray *items) {
      reminders = items;
      dispatch_semaphore_signal(ready);
    }];
    if (dispatch_semaphore_wait(ready,dispatch_time(DISPATCH_TIME_NOW,15*NSEC_PER_SEC)) || !reminders) {
      *failure = @"Unable to load reminders.";
      return nil;
    }
    for (EKReminder *item in reminders) {
      NSDateComponents *parts = item.dueDateComponents;
      if (!parts) continue;
      NSDate *due = [local dateFromComponents:parts];
      if (!due || [due compare:start] == NSOrderedAscending || [due compare:end] != NSOrderedAscending) continue;
      [result addObject:@{@"id":item.calendarItemIdentifier,@"title":item.title ?: @"Untitled",
                          @"source":source,@"time":parts.hour == NSDateComponentUndefined ? @"All day" : [date stringFromDate:due]}];
    }
  }
  return result;
}

static void execute(napi_env env, void *ptr) {
  @autoreleasepool {
    Query *q = (Query *)ptr;
    @try {
      NSString *failure = nil;
      NSDictionary *args = [NSJSONSerialization JSONObjectWithData:[q->input dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nullptr];
      NSArray *rows = readItems(args,&failure);
      if (rows) q->output = [NSJSONSerialization dataWithJSONObject:rows options:0 error:nullptr];
      q->error = failure;
    } @catch (NSException *exception) {
      q->error = @"Unable to read the selected source.";
    }
  }
}

static void complete(napi_env env, napi_status status, void *ptr) {
  Query *q = (Query *)ptr;
  napi_value value;
  if (q->output && status == napi_ok) {
    napi_create_string_utf8(env,(const char *)q->output.bytes,q->output.length,&value);
    napi_resolve_deferred(env,q->promise,value);
  } else {
    napi_value error;
    napi_create_string_utf8(env,(q->error ?: @"Calendar query failed.").UTF8String,NAPI_AUTO_LENGTH,&value);
    napi_create_error(env,nullptr,value,&error);
    napi_reject_deferred(env,q->promise,error);
  }
  napi_delete_async_work(env,q->work);
  delete q;
}

static napi_value query(napi_env env, napi_callback_info info) {
  size_t count = 1, length = 0;
  napi_value arg, promise, name;
  char buffer[8192];
  napi_get_cb_info(env,info,&count,&arg,nullptr,nullptr);
  if (!count || napi_get_value_string_utf8(env,arg,buffer,sizeof(buffer),&length) != napi_ok || length >= sizeof(buffer)-1) {
    napi_throw_type_error(env,nullptr,"Invalid query.");
    return nullptr;
  }
  Query *q = new Query{};
  q->input = [NSString stringWithUTF8String:buffer];
  napi_create_promise(env,&q->promise,&promise);
  napi_create_string_utf8(env,"MeshworkEventKit",NAPI_AUTO_LENGTH,&name);
  if (napi_create_async_work(env,nullptr,name,execute,complete,q,&q->work) != napi_ok ||
      napi_queue_async_work(env,q->work) != napi_ok) {
    if (q->work) napi_delete_async_work(env,q->work);
    delete q;
    napi_throw_error(env,nullptr,"Could not start calendar query.");
    return nullptr;
  }
  return promise;
}
NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env,"query",NAPI_AUTO_LENGTH,query,nullptr,&fn);
  napi_set_named_property(env,exports,"query",fn);
  return exports;
}
