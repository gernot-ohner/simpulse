"""Misuse raises in the caller and schedules nothing: triggering twice with succeed() or fail(),
triggering a timeout, failing with something that is no exception, and trigger() with a source that
has not been triggered itself.

events.py:178-179, events.py:195-198, events.py:167 (no `_ok` yet)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
done, fresh = log.name(env.event(), "done"), log.name(env.event(), "fresh")
done.succeed("first")
timeout = log.name(env.timeout(1), "timeout")
attempts = {
    "succeed-twice": lambda: done.succeed("second"),
    "fail-after-succeed": lambda: done.fail(ValueError("e")),
    "succeed-a-timeout": lambda: timeout.succeed(),
    "fail-without-exception": lambda: fresh.fail("text"),
    "trigger-from-untriggered": lambda: fresh.trigger(env.event()),
}
for what, attempt in attempts.items():
    try:
        attempt()
    except Exception as error:
        log("main", what, type(error).__name__)
log("main", "fresh", f"triggered={fresh.triggered}")
log.run()

log.show()
