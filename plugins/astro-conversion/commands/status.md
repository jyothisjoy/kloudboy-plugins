---
description: Show the conversion's progress, the open gate and the next command; records a gate approval the owner gives in reply
allowed-tools: Bash(node:*), Read
---
Show this project's astro-conversion progress. This command reads; it never starts another command.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs" status` in the project root and show its output to the owner as is, in a code block.
   - Exit 1 means the state file is invalid: show the message and stop. Do not repair the file by hand.
2. If a gate is waiting for approval, end with one line: what the owner must approve, the evidence file, and "Reply **approve <gate id>** to approve, or say what to change."
3. When the owner's next reply approves that gate (e.g. "approve G1", "approved", "yes, go ahead" in answer to it), record it:
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/state.mjs" approve <gate id> --note "<the owner's words, one line, no personal data>"`
   then show the new status. A reply that asks for changes is not an approval: leave the gate open and say which command to re-run after the changes.
4. Never approve a gate the owner did not approve, and never start the next command: tell the owner what it is.
