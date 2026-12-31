"""The exception a waiter receives is rebuilt as `type(exc)(*exc.args)`. If the constructor does not
accept those arguments, the waiter dies with a TypeError instead of getting a chance to handle the
failure. (Accidental, and specific to Python's exceptions.)

events.py:408, events.py:418
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


class Broken(Exception):
    def __init__(self, machine, hour):
        super().__init__(f"{machine} at {hour}")


def child():
    yield env.timeout(1)
    raise Broken("m1", 8)


def parent():
    try:
        yield env.process(child())
    except Broken:
        log("parent", "caught")


env.process(parent())
try:
    env.run()
except TypeError:
    log("main", "run-raised", "TypeError")

log.show()
