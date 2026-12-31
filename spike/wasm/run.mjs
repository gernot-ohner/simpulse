import fs from 'node:fs';
const b = fs.readFileSync(process.argv[2]);
const m = await WebAssembly.compile(b);
console.log('size', b.length, 'imports', JSON.stringify(WebAssembly.Module.imports(m)), 'exports', WebAssembly.Module.exports(m).map(x=>x.name).join(' '));
const { exports: e } = await WebAssembly.instantiate(m, {});
e.__wasm_call_ctors?.();
console.log('n=1000 total_wait', e.bank_total_wait(1000n), 'weighted', e.bank_weighted_wait(1000n), 'events', e.bank_events(1000n), 'mismatches', e.bank_mismatches(1000n));
for (let i=0;i<5;i++){ const t=performance.now(); const r=e.bank_total_wait(1000000n); console.log('n=1e6', r, (performance.now()-t).toFixed(1)+' ms', 'memory', e.memory.buffer.byteLength/1048576+' MiB'); }
