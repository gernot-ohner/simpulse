import sys, simpy
MASK=(1<<64)-1
class Rng:
    def __init__(s,seed): s.s=seed
    def pick(s,n):
        s.s=(s.s*6364136223846793005+1442695040888963407)&MASK
        return (s.s>>33)%n
RES,SIGS=2,5
class Node:
    def __init__(s,kind,what,ev,first,res=None): s.kind,s.what,s.t,s.first,s.res=kind,what,ev,first,res
    def at(s,first): return Node(s.kind,s.what,s.t,first,s.res)
def show(n): return ["hold","sig","end","req","fill","draw","ANY","ALL"][n.kind]+f"{n.what}"
class World:
    def __init__(w,seed,flags,verbose=False):
        g=Rng(seed); w.env=simpy.Environment(); w.log=[]; w.verbose=verbose
        w.sigs=[w.env.event() for _ in range(SIGS)]
        cap=1+g.pick(4)
        w.tank=simpy.Container(w.env,capacity=cap,init=1)
        w.res=[simpy.Resource(w.env,capacity=1+g.pick(3)) for _ in range(RES)]
        if verbose: print("tank",cap,"res",[r.capacity for r in w.res])
        w.procs=[]; w.flags=flags
        for _ in range(4): w.spawn(g.pick(1000000000),2+g.pick(7),False)
        w.spawn(g.pick(1000000000),60,True)
    def spawn(w,seed,left,jan):
        a=Actor(w,len(w.procs),seed,left,jan); w.procs.append(None)
        w.procs[a.pid]=w.env.process(a.run())
    def run(w):
        if w.flags//16%2:
            for t in range(1,60): w.env.run(until=t)
        w.env.run(until=200); return "".join(w.log)
class Actor:
    def __init__(a,w,pid,seed,left,jan):
        a.w,a.pid,a.g,a.left,a.janitor=w,pid,Rng(seed),left,jan
        a.mode,a.nodes,a.kept,a.units=0,[],[],[]
    def note(a,v):
        a.w.log.append(f" {a.pid}:{v}@{float(a.w.env.now)}")
        if a.w.verbose and v<10000000: print(f"{a.w.env.now} p{a.pid} {v}"+(" "+bin(v-100000)[3:] if v>=100000 else ""))
    def say(a,s):
        if a.w.verbose: print(f"{a.w.env.now} p{a.pid}    {s}")
    def world(a):
        x=int(a.w.tank.level)
        for r in a.w.res: x=(x*10+len(r.users))*100+len(r.queue)
        return x
    def bits(a):
        b=1
        for n in a.nodes: b=b*2+int(n.t.processed)
        return b
    def has_ask(a,f,l): return any(a.nodes[i].kind==3 for i in range(f,l+1))
    def leaf(a,at):
        g=a.g; a.fresh=True
        if a.kept and g.pick(3)==0:
            a.fresh=False
            return a.kept.pop().at(at)
        kind=g.pick(6); env=a.w.env
        if kind==0:
            d=g.pick(4); return Node(0,d,env.timeout(d),at)
        if kind==1:
            s=g.pick(SIGS); return Node(1,s,a.w.sigs[s],at)
        if kind==2:
            p=g.pick(4); return Node(2,p,a.w.procs[p],at)
        if kind==3:
            r=g.pick(RES); return Node(3,r,a.w.res[r].request(),at,a.w.res[r])
        m=1+g.pick(3)
        return Node(kind,m,(a.w.tank.put if kind==4 else a.w.tank.get)(m),at)
    def tree(a,depth):
        g=a.g; first=len(a.nodes); n=1+g.pick(3)
        if g.pick(12)==0: n=0
        kids=[]
        for _ in range(n):
            if depth>0 and g.pick(3)==0: a.tree(depth-1)
            else: a.nodes.append(a.leaf(len(a.nodes)))
            kids.append(a.nodes[-1].t)
            if g.pick(8)==0 and a.w.flags%2==0: kids.append(a.nodes[-1].t)
        kind=6+g.pick(2)
        a.nodes.append(Node(kind,len(kids),(simpy.AnyOf if kind==6 else simpy.AllOf)(a.w.env,kids),first))
    def settle(a,first,last,drop,spare,leave):
        for i,n in enumerate(a.nodes):
            if first<=i<=last: continue
            if n.kind==3:
                if n.t.processed and not leave:
                    a.note(1000+n.what); a.units.append(n)
                else:
                    n.t.cancel(); n.res.release(n.t)
            if n.kind in(4,5) and drop and i!=spare: n.t.cancel()
            if a.w.flags//8%2==1 and (n.kind<3 or n.kind>5):
                inside=spare<len(a.nodes) and a.nodes[spare].first<=i<=spare
                if not inside: a.g.pick(3)
    def choose(a,inner):
        n=len(a.nodes); j=a.g.pick(n+1)
        if j==n: return n
        if a.nodes[j].kind==3 or a.has_ask(a.nodes[j].first,j): return n
        if not inner and a.nodes[j].kind>=6 and j<n-1: return n
        return j
    def sub(a,j):
        b=a.nodes[j].first
        a.nodes=[x.at(x.first-b) for x in a.nodes[b:j+1]]
    def wait(a):
        a.mode=1
        return a.nodes[-1].t
    def run(a):
        target=a.step(99)
        while target is not None:
            try:
                yield target; c=99
            except simpy.Interrupt as i: c=i.cause
            target=a.step(c)
    def step(a,cause):
        g=a.g; nodes=a.nodes
        if a.mode>0:
            a.note(2000+cause); a.note(100000+a.bits()); a.note(10000000+a.world())
        over=a.mode==1 and cause==99
        if a.mode==2 or (cause!=99 and a.mode==1):
            last=len(nodes)-1
            c=1 if a.mode==2 else cause%4
            if c==2 and a.has_ask(0,last): c=1
            if c==3:
                j=g.pick(last+1)
                if j==last or (nodes[j].kind>=6 and a.w.flags//2%2==0): c=1
                else:
                    a.say(f"goes back to node {j} alone")
                    a.settle(nodes[j].first,j,g.pick(2)==0,last+1,True); a.sub(j); c=1
            nodes=a.nodes
            if c==0:
                k=a.choose(a.w.flags//2%2==1)
                drop=g.pick(2)==0 and (k>last or nodes[k].kind<6)
                a.say(f"gives up, keeps {k}, cancels={drop}")
                a.settle(last+1,last+1,drop,k,True)
                if k<=last: a.kept.append(nodes[k])
            if c==2:
                a.mode=2; a.say("detour")
                return a.w.env.timeout(g.pick(3))
            if c==1:
                root=nodes[-1].t
                if not root.processed:
                    a.say("rejoins"); return a.wait()
                a.note(3000); a.note(100000+a.bits()); over=True
        if over:
            nodes=a.nodes; last=len(nodes)-1
            j=g.pick(last+1); drop=g.pick(2)==0
            if j<last and nodes[j].kind>=6 and not nodes[j].t.processed and (a.w.flags//4%2==1 or not a.has_ask(nodes[j].first,j)):
                a.note(3100+j); a.say(f"goes to inner {j}, triggered={nodes[j].t.triggered}")
                a.settle(nodes[j].first,j,drop,last+1,False); a.sub(j)
                return a.wait()
            k=a.choose(True)
            a.settle(last+1,last+1,drop and (k>last or nodes[k].kind<6),k,False)
            if k<=last: a.kept.append(nodes[k]); a.say(f"keeps {k}")
        a.nodes=[]
        while a.left>0:
            a.left-=1
            if a.janitor:
                if a.left%2==0:
                    a.nodes.append(Node(0,1,a.w.env.timeout(1),0)); return a.wait()
                t=g.pick(5); c=g.pick(4)
                if t!=a.pid and a.w.procs[t].is_alive:
                    a.say(f"interrupts p{t} with {c}"); a.w.procs[t].interrupt(c)
                continue
            op=g.pick(12)
            if op<2:
                d=g.pick(3); a.nodes.append(Node(0,d,a.w.env.timeout(d),0)); a.say(f"hold {d}"); return a.wait()
            if op==2:
                s=g.pick(SIGS)
                if not a.w.sigs[s].triggered: a.w.sigs[s].succeed(1); a.say(f"fires {s}")
                continue
            if op==3:
                t=g.pick(4); c=g.pick(4)
                if t!=a.pid and a.w.procs[t].is_alive: a.w.procs[t].interrupt(c); a.say(f"interrupts p{t} with {c}")
                continue
            if op<7:
                if a.units:
                    n=a.units.pop(); a.note(1300+n.what); n.res.release(n.t)
                continue
            if op==7:
                a.nodes.append(a.leaf(0)); a.say("waits for "+show(a.nodes[0])+("" if a.fresh else " (kept)"))
                if not a.fresh and a.nodes[0].t.processed:
                    a.note(4000); a.nodes=[]; continue
                return a.wait()
            if op==8 and a.left>2:
                a.left-=2; s=g.pick(1000000); l=1+g.pick(3)
                a.w.spawn(s,l,False); a.say("spawns"); continue
            a.tree(g.pick(4)); a.say("waits for "+" ".join(f"{i}:{show(n)}[{n.first}..]" for i,n in enumerate(a.nodes)))
            return a.wait()
        while a.units:
            n=a.units.pop(); a.note(1300+n.what); n.res.release(n.t)
        a.mode=0; a.say("ends")
        return None
if __name__=="__main__":
    if sys.argv[1]=="show": World(int(sys.argv[2]),int(sys.argv[3]),True).run()
    else:
        f,c,fl=map(int,sys.argv[1:4])
        for s in range(f,f+c): print(f"{s}{World(s,fl).run()}")
