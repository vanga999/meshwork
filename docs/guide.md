# Meshwork user guide

[README](../README.md) · [简体中文](guide.zh-CN.md) · [Design](design.md)

[Notch panel](#macos-notch-panel) · [Notes and images](#documents) · [Today and Inbox](#personal-planner) · [Bot chat](#bot-chat) · [Targets and reviews](#targets-and-reviews)

## Run the local desktop preview

Install Node.js 24.15 or newer and pnpm. Install the agent you want to use, either a recent Codex CLI with App Server support or Claude Code 2.1.259 or newer. Configure its credentials in its own CLI for the native connection.

```sh
pnpm install
pnpm dev
```

1. Open **Projects**, choose **New project**, and save it with an existing workspace folder. The workflow defaults to **Default agent**.
2. Select **Run task**, choose the coding agent, and enter the objective. When the workflow finishes, the task enters **Awaiting review**. Send feedback from **Conversation** and select **Mark complete** when you accept the result.
3. To arrange steps, open **Bots → New workflow** and use **+** to add a coding agent, a custom bot, or a human decision. Drag nodes to position them and drag from an output to an input to connect them. Save the workflow and select it in **Edit project**. Use **Bots → New bot** to define a custom role and access.

In **Agents**, set the default for new tasks and manage each executable separately. **Configure LLM** accepts a base URL, model, and optional API key. Codex uses a Responses API base URL such as `https://gateway.example.com/v1`. Claude Code uses an Anthropic Messages API base URL such as `https://gateway.example.com`. Leave the base URL blank to use the agent CLI's own connection. A task keeps its agent, model, and endpoint for retries and follow-ups. The API key for a custom endpoint is encrypted by the operating system and only used for the matching endpoint.

Use **Add agent** to create another named Codex or Claude Code profile, or select **Custom command** to run your own executable. Custom command arguments are entered one per line and passed directly to the executable. The command runs in the task workspace, under your account, and is responsible for enforcing the requested access.

A custom command receives one JSON object on stdin with `version` (currently `1`), `prompt`, `workspace`, and `access` (`read-only` or `workspace-write`). It can also receive `model`, `followUp`, and `sessionId` if available. With a custom Base URL, it receives `endpoint.baseUrl` and a temporary `endpoint.token` to send as a bearer token. Write one JSON object with `summary`, `details`, and `files` to stdout. `files` lists paths relative to the workspace. Include `sessionId` to resume your own session on a follow-up. Send diagnostics to stderr and use a nonzero exit code on failure.

SQLite stores local data in the Electron user data directory. An interrupted step can be retried from its task card. Meshwork migrates existing project steps to local workflows, selects them in their original projects, and retains task history.

Use `pnpm build` to build the app, `pnpm start` to launch an existing build, and `pnpm test` to run automated tests for workflows, documents, calendars, chat and other features.

## Bots and local projects

Several projects can select the same local workflow. For example, combine a code reviewer and a human acceptance step on the Bots page, then select that workflow in two projects. Each task uses its project's directory and records the workflow and bot versions it starts with.

Nodes without unmet dependencies run in parallel. To join branches, connect each branch to the same input node. It runs after all its incoming nodes complete and receives their results. Parallel nodes share the project workspace. Previously saved workflows open with their original sequential links.

With a native Codex connection and a ChatGPT account, Meshwork can fall back to the account’s visible default model if the full model catalog no longer lists the model inherited from the CLI. Explicit model choices and custom endpoints are unchanged.

## Bot chat

In **Chat**, message a bot directly or start a group discussion. Use `@` to invite a bot to speak first, or quote a message to follow up. Group settings let you change members, set an avatar and pin the conversation.

Bot replies render Markdown headings, lists, quotes, tables and code blocks. Valid HTTP and HTTPS links open in the system browser. Raw HTML appears as text and remote images do not load automatically.

## macOS notch panel

While Meshwork is running, hover over the **top center of the built-in display** for about 160 ms. The panel shows the next event and up to two open local actions. It closes about 420 ms after the pointer leaves and stays open while you write.

- **Check Today.** Checking an action updates its source note. Events come from connected Apple calendars. See [Weekly planning and Apple services](#weekly-planning-and-apple-services-development-preview) for setup. Regular `pnpm dev` supports local actions and quick notes.
- **Take a quick note.** Choose **Quick note**, type text or press `⌘V` to paste screenshots. You can paste several images or save an image alone. Click × on a thumbnail to remove it. Going back or closing the panel keeps text and image drafts on this device, separately for each library.
- **Save to Notes.** Press `⌘Enter` or click **Save to Notes** to create a Markdown file in `Quick Notes/` in the current library. Images follow the text in paste order. The files live in `assets/` at the library root. If the library is in iCloud Drive, saved notes and attachments can sync across devices.
- **Open Meshwork.** The window icon at the top right brings the main window forward, restores it or reopens it. The adjacent chevron collapses the panel.
- **Turn off the panel.** Click your profile at the bottom of the sidebar, switch off **Personal settings → Show notch panel**, then click **Save changes**. The panel is enabled by default.

## Documents

Choose **Personal settings → Language** to preview English (default) or Simplified Chinese. **Save changes** remembers the language on this device.

### Library and organization

On macOS a fresh library defaults to **iCloud Drive → Meshwork** when available. Existing selections and nonempty local libraries stay in place. In **Personal settings → Document library**, use **Use iCloud Drive / Meshwork** or **Choose library** to switch without transferring existing files.

The note list previews the body, or pending actions when **Open items** is active. Use **… → Pin in folder** to keep a note at the top of its folder.

Click the star beside a note title to add it to **Favorites**. Click the icon before the title to choose, change or remove an emoji. **Recent** lists the most recently modified notes. Each sidebar section shows five notes by default. In **Personal settings → Document library → Sidebar note limits**, choose 3, 5, 10 or 20 for each section. Changes apply immediately. Limits and collapsed sections stay on this device.

Open the same iCloud Drive library on Mac, iPhone and iPad to share favorites, icons and folder pins through `meshwork.shortcuts.json`. Under **Personal settings → Document library**, choose **Import local favorites, icons and pins** to merge older desktop preferences. Shared order and icons take precedence. If the file does not exist, the first change to a favorite, icon or pin also includes previous local entries. Anyone with access to the library can see these details. If a conflict occurs, wait for the file to download, refresh and review before retrying.

Use the folder button beside the filter to create folders, including nested paths. Select a folder to rename it or delete it when empty. Choose a destination in **New note**, or click the folder above a note title to move it within the library. Open today's note with **… → Daily note**. Search titles, text and tags, filter by folder or tag, and use **Open items** to find notes with unfinished Markdown checkboxes. **New task** copies just that item's text into the task form for review. Completion remains manual.

Choose **Add tag** below a note title to select a tag or type a new name and press Enter. Click a tag to filter notes or × to remove it. New notes inherit the active tag filter. Double-click a tag in the sidebar or focus it and press `F2` to rename it across the current library. Press Enter to save or Esc to cancel. Choose an unused name to keep tags separate. Tags live in a hidden comment at the end of the Markdown file. Headings and inline `#` text never create tags.

### Editing, images and sharing

- **Titles and navigation.** A regular note’s title is independent of its body. Start with a paragraph or any heading level. Toggle **Table of contents** and select a heading to jump to that section. Meshwork remembers the toggle on this device.
- **Links.** Type `/link` to add a web link. Click to open it in the system browser, or hover to edit or remove it. HTTP and HTTPS are supported.
- **Paste text and images.** Use `⌘V` or `Ctrl+V` in the body. Formatted text can retain bold, italics, underline, strikethrough, text color and highlights. Pasted images appear at the cursor and are saved as PNG files in `assets/` at the library root. Both regular and quick notes limit each image to 20 MiB, including after PNG conversion. Include the assets folder in backups.

Choose **… → Export PDF** on a note in the list to save an A4 PDF. The PDF includes available pasted images and saved drawing previews. External images appear as text. The same menu contains **Move to Trash**.

Use **Forward to chat** to choose a direct or group conversation. Add an optional message and select **Send**. The expandable card keeps a text snapshot. Later edits, image files and drawing files stay out of the conversation. For long notes, bots receive the first 32,000 characters on the initial turn.

Use the panel button beside the note title or press `⌘\` (Windows/Linux `Ctrl+\`) to toggle focus mode. It hides the note list, folder and tag shortcuts, note path and linked targets. This device remembers the setting. Use `⌘K` or `Ctrl+K` to search without leaving focus mode.

Notes render Markdown as you type. In a list, press Enter for another item, Tab to nest it under the previous item, or Shift+Tab to move it up one level. Bullet levels use dots, rings and squares. Empty items support Chinese IME composition. Type `/` at the start of a line or after whitespace and search in English or Chinese, for example `/h2`, `/todo` or `/表格`. Use ↑ and ↓ to select, Enter or Tab to apply, and Escape to keep the literal text. Check off tasks and open local drawings directly in the note. Use `/draw` to insert a drawing at the cursor. In a fenced code block, Tab inserts a tab or indents selected lines. Shift+Tab removes one level of indentation. In a `/code` block, use the language selector to override automatic highlighting or choose plain text. The selection is saved in the Markdown fence.

### Drawings and storage

Click **Drawing** to choose or create a folder. Enter a name or leave it blank for a dated .excalidraw file. Edit the title below the toolbar to rename the file. Use **Add tag** beside the title to choose a tag or type one and press Enter. Click a tag to filter notes and drawings together. Standalone drawings store tags in the .excalidraw file. Embedded drawings use their parent note’s tags. Changes save automatically. Click **Done** to return to the list. Click **…** or right-click a standalone drawing to pin it in its folder, link it to a target, move it, save a copy, export a PDF or move it to Trash. Moving clears the old folder pin. Type `/drawing` in a note to embed a board. Click the preview to edit again. Keep the adjacent assets folder with your note when moving it. Removing the note leaves its drawing files intact. **… → Import drawing** imports a copy of an Excalidraw v2 file. Drawings autosave and export to PNG, SVG or .excalidraw. Export the editable file before discarding conflicted edits. The library indexes up to 2,000 drawings of up to 32 MiB each and loads scenes on demand.

Notes autosave locally. The **Saving…** indicator stays in place while you type. Press `⌘S` or `Ctrl+S` to save manually. Refresh to read external changes. Save a copy if a revision conflict is detected. Check Finder for download and sync status and avoid editing the same note simultaneously on multiple devices. Libraries load up to 2,000 UTF-8 Markdown files of at most 1 MiB each (about 32 MiB total). The app database stays local.

## Books, RSS and Read later

Open Reading in the sidebar and switch between Books, RSS, Web clips and Read later at the top of the page. Use the left and right arrow keys when a tab has focus.

On Mac, choose the document library in Settings before importing. Select iCloud Drive / Meshwork to let iCloud Drive transfer the files. Check the destination shown in Books. Switching libraries leaves existing books in the previous library.

Import PDFs or DRM-free text EPUBs up to 200 MiB each. Meshwork copies the original into Books and stores progress and annotations in a matching `<id>.book.json` file. Keep both files together. EPUB reading currently uses reflowed text without illustrations. Select text to highlight, comment or append to a Markdown note in Reading. Follow the source link to return to the page or article. Use the bookmark to save an item for later. Archived books can be restored from the Archived filter.

PDFs fit the available space as you resize the window or toggle highlights. Use ← and → to turn pages. Zoom in to scroll through details, then choose Fit page to restore the full page.

The Mac app reloads progress when you enter Books or return to the window. Download pending files in Finder before refreshing. Local saves do not confirm iCloud delivery. Concurrent offline edits can still conflict. Choose the same library on iPhone and iPad to resume reading.

Hover over a book card or open the reader and click Delete book. Once confirmed, the library copy and its progress file move to Trash in one folder. The deletion syncs across the library. The original import source and Markdown notes remain. To recover a book, move both files from the trashed folder back into Books. Archive a book to hide it without removing files.

RSS, Atom and JSON feeds refresh on entry and every 15 minutes while RSS stays open. Import or export subscriptions with OPML. Article text stays in memory temporarily. Read later, favorites and linked notes keep lightweight references on this Mac along with any annotations. Reopening a link may require a network connection.

Subscriptions, groups and read markers live in `meshwork.rss.json` in the library and can sync through iCloud Drive. Anyone with library access can see the URLs and read markers. Avoid private feed tokens in shared libraries.

For offline reading, open an article with an original link and select Clip. Meshwork tries to extract the full text and save it in Web clips. You can paste the text manually if extraction fails.

### Web clips

Paste an article URL in the Web clips list or select Clip article. Review the title, byline and text before saving. For verification pages or sites that require sign-in, paste the article text manually. Text and source are saved in Markdown under \`Reading/Articles\` in the current library. Images and video are omitted. Keep the filename and source, time and byline header intact for the reader. The file can sync via iCloud Drive. Reading state and highlights stay on this Mac.

## Personal planner

A dot under a date in **Today** marks a local plan, deadline, connected calendar event or open reminder. Selecting a visible date keeps the strip in place. The arrows move one full row at a time and keep the same column selected. Click **Today** to return to the current day.

**Today** opens by default with today's plans, due and outstanding items, active runs and tasks requiring attention. **Inbox** opens on **Scheduled** for actions with a plan or deadline. Choose **Unscheduled** for undated actions or **All** for all open actions. **Completed** lists finished actions with or without dates. In Today and Inbox, press Enter or click Add to save just the task as a .mwtask file under Inbox. Choose Create document on the right of the task row, just before Schedule, to create and open a linked Markdown note. The new note starts with the task title and an empty body. Edit the title independently and click the fixed **Task** label to return to the task. **Open document** finds the note even after you move it within the library. Deleting either item leaves the other intact. Checking an item marks it complete and can be undone. The trash button deletes the selected line after confirmation. A standalone capture with no other content goes to Trash. Linked agent tasks are retained. Use the clock to set a planned day, local start time and separate deadline. **Calendar** displays these dates by month and day, without automatically running tasks.

Scheduling or delegating adds a Markdown comment with the item ID and dates. Remove this comment when duplicating an item. After **Mark complete**, choose **Source item → Add reviewed summary** to preview the latest successful summary. **Append and complete** writes it into the original note and checks the item. This content syncs with the library. Execution history remains local. Moving or changing the source or duplicating its ID can prevent writeback.

## Weekly planning and Apple services (development preview)

Choose Calendar → Week. Drag an open local plan to an hourly slot or the Any row without changing its deadline. Use Schedule to set exact minutes.

On macOS 14+ with Xcode Command Line Tools and Node-API headers, quit other Meshwork instances and run `pnpm dev:apple`. This builds the EventKit module and an ad hoc signed development copy of Electron under dist/native. Standard development mode supports local planning without Apple services.

Click your profile at the bottom of the sidebar and open Calendar & Reminders in Settings to manage each connection. macOS requests full access. Meshwork reads events for visible dates and filters reminders from selected lists by due date, including completed items. Month cells show titles and start times alongside local plans and deadlines. Select a date to expand all its entries. Check one or more calendars or lists and click Save changes to display them in Today and Calendar. Meshwork refreshes after saving, on window focus and once per minute while visible. Disconnect clears a local selection. Revoke OS access in Privacy & Security.

Double-click a date or click **New**. **Event** and **Reminder** save directly to the selected writable calendar or list. Select an iCloud source for account sync. **Task** and quick capture stay in the Meshwork library by default. Optional task sync can also create events. Double-click an editable Apple entry or use **Edit** in the day agenda to reschedule or delete it. Recurring event changes apply to one occurrence. Editing or deleting a recurring reminder affects future repeats. Change existing recurrence rules in Apple. Invitations with attendees and read-only sources are view-only.

Check a reminder in the day agenda to complete it. Use **Show completed** to reopen it. Reminders with no due date are omitted. If an item changes elsewhere during editing, keep a copy of your changes and refresh before retrying.

The **Note** button lets you choose a folder (default `Calendar/`) before saving the event title and time. The library may sync via iCloud Drive. Edit the note title to update its first Markdown heading. Older calendar notes appear under `Calendar/` while their files remain in `Meetings/`. The same calendar and occurrence identifiers reopen the note. Account or identifier changes can break the association. Calendar changes do not modify existing notes.

### Sync scheduled tasks to Apple Calendar

Start with `pnpm dev:apple`. In **Personal settings → Calendar & Reminders**, connect Apple Calendar and select a writable calendar. Enable **Sync scheduled tasks to Apple Calendar**, choose a destination and a default duration (30 minutes initially), then save changes. Sync is off by default. Enabling it also exports existing open, dated tasks in the current library. People with access to the calendar can see their titles and times.

- **Schedule.** Today, Inbox, Calendar and note checkboxes use the planned date, falling back to the deadline. Tasks without a time become all-day events. Undated tasks stay local. Click the clock beside a task to edit its title and schedule.
- **Update.** Titles and start times sync both ways. Completing a task adds ✅ to the event title. Reopening it removes the marker. Deleting a task or clearing all dates removes its event. Missing or inaccessible events leave the task intact. Conflicting changes pause sync for that pair.
- **Scope.** Meshwork checks after saves, on window focus, and every minute while visible. Refresh Today or Calendar to check manually. Links are stored locally. Enable sync on one Mac per library to avoid duplicates. Turning off sync keeps existing events. Switching calendars pauses old links until you select the original calendar again.

## Targets and reviews

In **Targets → New target**, enter a title to create a top-level target. Only top-level targets appear in the sidebar. Type a subtarget and press Enter to add it, check it off when achieved, or click its title to open it. Click the parent title to return. Success criteria use the Markdown note editor. Type `/` to insert headings, lists or action items. Target and review dates are optional. New targets start with reminders off. **Today** lists active targets due for review. Use **Write review** to record outcomes, cite notes and choose the next date. Backdated entries keep current reminders and health unchanged. Use **Edit** to pause or finish a target and **Archive** to reopen one.

Use **Manage links** or link a note or folder from **Documents**. Folders include nested notes on refresh. Unlinking preserves files and review history. References open current content. Reconnect files moved outside Meshwork manually. Back up the library's hidden `.meshwork/targets/` directory, which holds one JSON file per target (up to 4 MiB each). Cross-device iCloud sync is unverified. Avoid simultaneous edits.
