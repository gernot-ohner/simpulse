"""Once a request has been triggered, cancel() does nothing, neither while the grant event still waits
to be processed nor afterwards. The process keeps the unit and must release it.

resources/base.py:80 (`if not self.triggered`)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.Resource(env, 1)


def a():
    req = res.request()
    req.cancel()
    log("a", "cancelled-before-processing", f"count={res.count}")
    yield req
    log("a", "granted")
    req.cancel()
    log("a", "cancelled-after-processing", f"count={res.count}")
    yield res.release(req)
    log("a", "released", f"count={res.count}")


env.process(a())
log.run()

log.show()
