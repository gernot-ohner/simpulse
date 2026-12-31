import simpy

env = simpy.Environment()
store = simpy.PriorityStore(env)
for name in 'abcde':
    store.put(simpy.PriorityItem(1, name))
print(*(store.get().value.item for _ in 'abcde'))
