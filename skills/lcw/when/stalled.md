# When an agent stalls

Waiting does not clear a stall, and the work stays an agent's, not yours. Ask yourself first whether it still makes sense for what the person wants, or can be cut.

1. Ask it once what it is doing and what it needs: SendMessage to its id. If it answers and moves again, let it finish.
2. If LCW names the same agent again, or it is going in circles, stop it: TaskStop with its id. If it cannot be stopped, stop the agent that launched it.
3. Give its work to a fresh agent with what you learned, on the model `models.md` gives that task. For a worker, run `lcw task <task> todo` first, and say in the brief that an earlier worker may have left half-done changes in the files it owns. If it stood still on a shell command, name the command, and have it run from a file.
4. `lcw ledger "<the agent> stalled on <its work>: <what you did>"`.

Where an extra orchestrator launched it, tell that orchestrator first, and step in if it does not act.

**No agent listed.** When LCW says a Build has nothing at work, an agent may have ended without its report reaching you: look with ListAgents, tell it to carry on, and launch its task again only if it does not answer.

**A rate limit** clears by itself. Start a background wait (`sleep 300` with run_in_background), then tell the same agent to carry on. Where the agent is an extra orchestrator's, tell the orchestrator, so that it still learns the task finished. At a usage limit launch nothing: `lcw pause mark`.

**An error that does not clear**, such as failed authentication or a prompt that is too long, or two failed tries at carrying on: go to step 3.

**An agent that gave its report and is still listed** has background work of its own running. When LCW names it and its report was complete, stop it with TaskStop. Any other agent whose turn has ended needs no stop.
