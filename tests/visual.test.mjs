import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessibleCode, contrast, normalizeVisual, visualModes, categorySymbol } from '../src/lib/accessibility.ts';
import { DEFAULT_SCHEDULE_CODES } from '../src/lib/config.ts';
test('every schedule palette passes WCAG AA 4.5:1 text contrast',()=>{
 for(const mode of visualModes) for(const code of DEFAULT_SCHEDULE_CODES){
  const mapped=accessibleCode(code,mode);
  assert.ok(contrast(mapped.color,mapped.text_color)>=4.5,`${mode} ${code.code}`);
  assert.equal(mapped.code,code.code);assert.equal(mapped.kind,code.kind);assert.ok(categorySymbol[code.kind]);
 }
});
test('preference normalization rejects malformed values and keeps only supported fields',()=>{
 assert.deepEqual(normalizeVisual(null),{mode:'standard',icons:false});
 assert.deepEqual(normalizeVisual({mode:'invalid',icons:1}),{mode:'standard',icons:false});
 assert.deepEqual(normalizeVisual({mode:'high-contrast',icons:true,auth_id:'other'}),{mode:'high-contrast',icons:true});
});
