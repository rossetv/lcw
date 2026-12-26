#!/bin/sh
# Starts Node for hook-publish.mjs only where the command may publish something, so that any other command costs a few ms.
in=$(cat)
c=${in#*'"command":'}
case $c in
  *push* | *release* | *workflow* | *publish* | *type=registry* | *--bypass*) ;;
  *gh*) case $c in *pr*) ;; *) exit 0 ;; esac ;;
  *) exit 0 ;;
esac
printf %s "$in" | node "${0%/*}/hook-publish.mjs"
s=$?
[ "$s" = 0 ] || [ "$s" = 2 ] && exit "$s"
printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"If this session drives an LCW run: LCW'\''s check before publishing failed to run and let this command through. The rule holds all the same: if it publishes the run'\''s work before its Review has passed, stop and undo what can be undone. Tell the person."}}'
exit 0
