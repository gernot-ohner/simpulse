"""Yielding something that is no event raises RuntimeError straight out of run(). It is not thrown into
the process and does not go through its Process event; the process stays alive and never resumes.

events.py:437-445
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def a():
    try:
        yield 5
    except BaseException as error:
        log("a", "caught", type(error).__name__)


p = env.process(a())
try:
    env.run()
except RuntimeError:
    log("main", "run-raised", "RuntimeError", f"alive={p.is_alive}")
log.run()

log.show()
