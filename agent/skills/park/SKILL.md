---
name: park
description: Save where this Herdr space was left (goal, state, next step) so the focus mod shows it when the user comes back. Use when the user types /park, asks to park or save the context of this session, or says they are stepping away from this work.
argument-hint: "[optional note about what to remember]"
triggers:
  - user
  - model
allowed-tools: Write(/tmp/herdr-focus-park-*.txt), Bash(__FOCUS__ park --from /tmp/herdr-focus-park-*)
permissions:
  allow:
    - Write(/tmp/herdr-focus-park-*.txt)
    - Exec(__FOCUS__ park --from /tmp/herdr-focus-park-)
---

# Park this space

The user is leaving this work and wants to find their place again later. Write three short lines from what this session actually did, then save them. Do not start new work, and do not ask questions unless the session has nothing to summarize.

1. From the conversation so far, write, in the language the user has been using, three lines of at most 200 characters each:
   - `goal:` what this work is trying to achieve.
   - `state:` what is done and what is not. Name the concrete artifact where one exists (branch, pull request, file, command that was running).
   - `next:` the single first thing to do on return, starting with a verb.
   If the user passed a note with the command, work it into the line it belongs to.
2. Write those three lines, and nothing else, with your file-writing tool to a new file named `/tmp/herdr-focus-park-<six random letters>.txt`:

   ```
   goal: <goal>
   state: <state>
   next: <next>
   ```

3. Save it by running exactly this, with only the file name changed:

   ```sh
   __FOCUS__ park --from /tmp/herdr-focus-park-<the same six letters>.txt
   ```

   The summary travels in the file, never on the command line: do not pass any of its text as an argument, through `echo`, a pipe or a heredoc.
4. Report the three lines back and what the command printed. If it says the session is not inside the Herdr app, that the space was not found or that a line is missing, say so: nothing was saved.

The command writes only under `~/.local/state/herdr-focus/park/` and removes the note file once saved. The focus mod copies the summary into the space's Context column and makes `next` the space's next action. State what the session did, never what was merely planned or assumed.
