#define NAPI_VERSION 8
#include <node_api.h>
#import <Foundation/Foundation.h>
#import <EventKit/EventKit.h>
#import <AppKit/NSColor.h>
#import <AppKit/NSColorSpace.h>

// The EventKit store and all its objects stay on the worker side. Only JSON crosses into JS.
struct Query {
  napi_async_work work;
  napi_deferred promise;
  NSString *input;
  NSData *output;
  NSString *error;
};

static NSString *revision(EKCalendarItem *item) {
  return [NSString stringWithFormat:@"%.6f",item.lastModifiedDate.timeIntervalSince1970];
}

static void addTarget(NSMutableDictionary *row, EKCalendarItem *item, NSDateFormatter *dayKey) {
  BOOL event = [item isKindOfClass:EKEvent.class];
  EKEvent *e = event ? (EKEvent *)item : nil;
  row[@"repeating"] = @(item.hasRecurrenceRules || e.isDetached);
  if (!item.calendar.allowsContentModifications || item.hasAttendees || !item.calendarItemIdentifier || !item.lastModifiedDate) return;
  NSMutableDictionary *target = [@{@"localId":item.calendarItemIdentifier,@"revision":revision(item),
    @"originalDay":event ? [dayKey stringFromDate:e.startDate] : row[@"day"]} mutableCopy];
  if (event) target[@"occurrence"] = @(e.startDate.timeIntervalSince1970);
  row[@"target"] = target;
}

static NSDate *parseDate(NSDateFormatter *date, NSString *day, NSString *clock) {
  date.dateFormat = @"yyyy-MM-dd HH:mm";
  NSString *value = [NSString stringWithFormat:@"%@ %@",day,clock ?: @"00:00"];
  NSDate *result = [date dateFromString:value];
  return result && [[date stringFromDate:result] isEqual:value] ? result : nil;
}

// Only events created by the task bridge may be updated through this path.
static NSString *taskURL(NSString *key) {
  return [@"meshwork://task/" stringByAppendingString:key];
}

static NSDictionary *taskSnapshot(EKEvent *event, NSString *key, EKCalendar *cal, NSDateFormatter *day) {
  if (!event || ![event isKindOfClass:EKEvent.class] || ![event.URL.absoluteString isEqual:taskURL(key)] ||
      ![event.calendar.calendarIdentifier isEqual:cal.calendarIdentifier] || event.hasAttendees ||
      event.hasRecurrenceRules || event.isDetached || event.status == EKEventStatusCanceled ||
      !event.startDate || !event.endDate || !event.title.length) return @{@"key":key};
  NSMutableDictionary *row=[@{@"key":key, @"title":event.title, @"day":[day stringFromDate:event.startDate],
    @"endDay":[day stringFromDate:event.allDay ? [event.endDate dateByAddingTimeInterval:-1] : event.endDate]} mutableCopy];
  if (!event.allDay) {
    NSDateFormatter *time=[day copy];
    time.dateFormat=@"HH:mm";
    row[@"start"]=[time stringFromDate:event.startDate];
    row[@"end"]=[time stringFromDate:event.endDate];
  }
  addTarget(row,event,day);
  return row;
}

static NSArray *writeItem(NSDictionary *args, EKEventStore *store, EKCalendar *cal, BOOL events,
                          NSCalendar *local, NSDateFormatter *date, NSString **failure) {
  if (!cal.allowsContentModifications) { *failure = @"This source is read-only."; return nil; }
  NSString *operation = args[@"operation"];
  EKCalendarItem *item = nil;
  BOOL create = [operation isEqual:@"create"];
  NSString *key=args[@"taskKey"];
  NSDateFormatter *dayKey=[date copy];
  if (key && create) {
    // Recover a committed create if the app stopped before persisting its local ID.
    NSDate *start=[date dateFromString:args[@"day"]];
    if (!start) { *failure=@"Invalid date."; return nil; }
    NSDate *end=[local dateByAddingUnit:NSCalendarUnitDay value:1 toDate:start options:0];
    NSPredicate *predicate=[store predicateForEventsWithStartDate:start endDate:end calendars:@[cal]];
    EKEvent *found=nil;
    for (EKEvent *event in [store eventsMatchingPredicate:predicate]) {
      if (![event.URL.absoluteString isEqual:taskURL(key)]) continue;
      if (found) { *failure=@"Multiple events match this task."; return nil; }
      found=event;
    }
    if (found) return @[taskSnapshot(found,key,cal,dayKey)];
  }
  if (create) {
    if (events) item = [EKEvent eventWithEventStore:store];
    else item = [EKReminder reminderWithEventStore:store];
    item.calendar = cal;
    if (key) item.URL=[NSURL URLWithString:taskURL(key)];
  } else {
    NSDictionary *target = args[@"target"];
    if (events) {
      NSDate *start = [date dateFromString:target[@"originalDay"]];
      if (!start) { *failure = @"Invalid original date."; return nil; }
      NSDate *end = [local dateByAddingUnit:NSCalendarUnitDay value:1 toDate:start options:0];
      NSPredicate *query = [store predicateForEventsWithStartDate:start endDate:end calendars:@[cal]];
      for (EKEvent *candidate in [store eventsMatchingPredicate:query]) {
        if ([candidate.calendarItemIdentifier isEqual:target[@"localId"]] &&
            candidate.startDate.timeIntervalSince1970 == [target[@"occurrence"] doubleValue]) {
          if (item) { *failure = @"Ambiguous event. Refresh the calendar."; return nil; }
          item = candidate;
        }
      }
    } else {
      item = [store calendarItemWithIdentifier:target[@"localId"]];
      if (![item isKindOfClass:EKReminder.class]) item = nil;
    }
    if (!item || item.hasAttendees || ![item.calendar.calendarIdentifier isEqual:cal.calendarIdentifier] ||
        !item.lastModifiedDate || ![revision(item) isEqual:target[@"revision"]]) {
      *failure = @"This item changed or is no longer editable. Refresh and try again."; return nil;
    }
  }
  if (key && !create && !taskSnapshot((EKEvent *)item,key,cal,dayKey)[@"target"]) {
    *failure=@"The linked event is no longer editable."; return nil;
  }
  NSError *error = nil;
  BOOL ok = NO;
  if ([operation isEqual:@"delete"]) {
    ok = events ? [store removeEvent:(EKEvent *)item span:EKSpanThisEvent commit:YES error:&error]
                : [store removeReminder:(EKReminder *)item commit:YES error:&error];
  } else if (!events && [operation isEqual:@"complete"]) {
    EKReminder *reminder = (EKReminder *)item;
    reminder.completed = [args[@"completed"] boolValue];
    ok = [store saveReminder:reminder commit:YES error:&error];
  } else if (create || [operation isEqual:@"update"]) {
    NSDate *start = parseDate(date,args[@"day"],args[@"start"]);
    if (!start) { *failure = @"Invalid local date or time."; return nil; }
    item.title = args[@"title"];
    if (events) {
      EKEvent *event = (EKEvent *)item;
      NSDate *end = parseDate(date,args[@"endDay"],args[@"end"]);
      if (end && !args[@"start"]) end = [local dateByAddingUnit:NSCalendarUnitDay value:1 toDate:end options:0];
      if (!end || [end compare:start] != NSOrderedDescending) { *failure = @"End must be after start."; return nil; }
      event.allDay = !args[@"start"];
      event.startDate = start;
      event.endDate = end;
    } else {
      EKReminder *reminder = (EKReminder *)item;
      NSCalendarUnit units = NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay;
      if (args[@"start"]) units |= NSCalendarUnitHour | NSCalendarUnitMinute;
      NSDateComponents *due = [local components:units fromDate:start];
      due.calendar = local;
      if (args[@"start"]) due.timeZone = local.timeZone;
      reminder.dueDateComponents = due;
      if (create || args[@"repeat"] || reminder.hasRecurrenceRules) reminder.startDateComponents = due;
    }
    if (args[@"repeat"] && ![args[@"repeat"] isEqual:@"none"]) {
      if (item.hasRecurrenceRules || (events && [(EKEvent *)item isDetached])) {
        *failure = @"Edit the existing series in Apple."; return nil;
      }
      NSDictionary *frequencies = @{@"daily":@(EKRecurrenceFrequencyDaily),@"weekly":@(EKRecurrenceFrequencyWeekly),
        @"monthly":@(EKRecurrenceFrequencyMonthly),@"yearly":@(EKRecurrenceFrequencyYearly)};
      [item addRecurrenceRule:[[EKRecurrenceRule alloc] initRecurrenceWithFrequency:
        (EKRecurrenceFrequency)[frequencies[args[@"repeat"]] integerValue] interval:1 end:nil]];
    }
    if (args[@"alert"]) {
      NSInteger minutes = [args[@"alert"] integerValue];
      item.alarms = minutes < 0 ? @[] : @[[EKAlarm alarmWithRelativeOffset:-60.0*minutes]];
    }
    ok = events ? [store saveEvent:(EKEvent *)item span:EKSpanThisEvent commit:YES error:&error]
                : [store saveReminder:(EKReminder *)item commit:YES error:&error];
  }
  if (!ok) { *failure = error.localizedDescription ?: @"Apple could not save this change."; return nil; }
  if (key && ![operation isEqual:@"delete"]) {
    NSMutableDictionary *saved=[taskSnapshot((EKEvent *)item,key,cal,dayKey) mutableCopy];
    if (item.calendarItemIdentifier) saved[@"localId"]=item.calendarItemIdentifier;
    return @[saved];
  }
  return @[];
}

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
                          @"writable":@(cal.allowsContentModifications),@"account":cal.source.title ?: @""}];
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
  if (args[@"taskLinks"]) {
    for (NSDictionary *link in args[@"taskLinks"]) {
      EKEvent *event=(EKEvent *)[store calendarItemWithIdentifier:link[@"localId"]];
      [result addObject:taskSnapshot(event,link[@"key"],cal,date)];
    }
    return result;
  }
  if (args[@"operation"]) return writeItem(args,store,cal,events,local,date,failure);
  NSDate *start = [date dateFromString:args[@"day"]];
  if (!start) { *failure = @"Invalid date."; return nil; }
  NSString *source = [NSString stringWithFormat:@"%@ · %@",cal.source.title ?: @"Apple",cal.title ?: @"Untitled"];
  NSInteger days = args[@"days"] ? [args[@"days"] integerValue] : 1;
  if (days < 1 || days > 42) { *failure = @"Invalid date range."; return nil; }
  NSDate *end = [local dateByAddingUnit:NSCalendarUnitDay value:days toDate:start options:0];
  NSDateFormatter *dayKey = [date copy];
  NSColor *rgb = [cal.color colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
  NSString *color = rgb ? [NSString stringWithFormat:@"#%02lx%02lx%02lx",
    lround(rgb.redComponent*255),lround(rgb.greenComponent*255),lround(rgb.blueComponent*255)] : @"#3885ed";
  date.dateFormat = @"HH:mm";
  if (events) {
    NSPredicate *predicate = [store predicateForEventsWithStartDate:start endDate:end calendars:@[cal]];
    for (EKEvent *event in [store eventsMatchingPredicate:predicate]) {
      if (event.status == EKEventStatusCanceled || !event.startDate || !event.endDate) continue;
      NSString *key = event.calendarItemExternalIdentifier ?: event.calendarItemIdentifier;
      if (event.hasRecurrenceRules || event.isDetached) {
        key = [key stringByAppendingFormat:@"-%.0f",(event.occurrenceDate ?: event.startDate).timeIntervalSince1970];
      }
      NSMutableDictionary *base = [@{@"id":key,@"title":event.title ?: @"Untitled",@"color":color,@"source":source,
        @"startDay":[dayKey stringFromDate:event.startDate],
        @"endDay":[dayKey stringFromDate:event.allDay ? [event.endDate dateByAddingTimeInterval:-1] : event.endDate]} mutableCopy];
      if (!event.allDay) {
        base[@"start"] = [date stringFromDate:event.startDate];
        base[@"end"] = [date stringFromDate:event.endDate];
      }
      addTarget(base,event,dayKey);
      // Split at local midnights. An event ending at midnight belongs to the preceding day.
      NSDate *cursor = [local startOfDayForDate:[event.startDate laterDate:start]];
      while ([cursor compare:end] == NSOrderedAscending) {
        if ([cursor compare:event.endDate] != NSOrderedAscending && ![event.startDate isEqualToDate:cursor]) break;
        NSDate *next = [local dateByAddingUnit:NSCalendarUnitDay value:1 toDate:cursor options:0];
        NSString *from = [event.startDate compare:cursor] == NSOrderedAscending ? @"00:00" : [date stringFromDate:event.startDate];
        NSString *to = [event.endDate compare:next] == NSOrderedAscending ? [date stringFromDate:event.endDate] : @"24:00";
        NSMutableDictionary *row = [base mutableCopy];
        row[@"day"] = [dayKey stringFromDate:cursor];
        row[@"time"] = event.allDay ? @"All day" : [NSString stringWithFormat:@"%@ – %@",from,to];
        [result addObject:row];
        cursor = next;
      }
    }
  } else {
    NSPredicate *predicate = [store predicateForRemindersInCalendars:@[cal]];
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
      NSMutableDictionary *row = [@{@"id":item.calendarItemIdentifier,@"title":item.title ?: @"Untitled",
        @"day":[dayKey stringFromDate:due],@"color":color,@"source":source,@"completed":@(item.completed),
        @"time":parts.hour == NSDateComponentUndefined ? @"All day" : [date stringFromDate:due]} mutableCopy];
      if (parts.hour != NSDateComponentUndefined) row[@"start"] = row[@"time"];
      addTarget(row,item,dayKey);
      [result addObject:row];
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
  napi_set_named_property(env,exports,"write",fn);
  napi_set_named_property(env,exports,"taskEvents",fn);
  return exports;
}
