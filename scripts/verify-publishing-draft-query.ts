import assert from 'node:assert/strict'
import { PublishingGenericActionSchema, PublishingGenericQuerySchema } from '../src/lib/publishing-generic-contract'

const draftId = '00000000-0000-4000-8000-000000000020'
const input = { resource: 'profile', draftId } as const
const query = new URLSearchParams({ ...input, draftVersion: '2' })
assert.deepEqual(PublishingGenericQuerySchema.parse(Object.fromEntries(query)), { ...input, draftVersion: 2 })
assert.deepEqual(PublishingGenericQuerySchema.parse({ ...input, draftVersion: 2 }), { ...input, draftVersion: 2 })

const invalid = ['', '0', '-1', '1.5', '1e1', ' 2', '0x2', '2147483648']
for (const draftVersion of invalid) {
  query.set('draftVersion', draftVersion)
  assert.equal(PublishingGenericQuerySchema.safeParse(Object.fromEntries(query)).success, false)
}

const prepare = { action: 'prepare', requestKey: 'fixture-draft-preparation', draftId, draftVersion: 2,
  profileRevision: 1, targetIds: [draftId], contentHash: 'a'.repeat(64) }
assert.equal(PublishingGenericActionSchema.safeParse(prepare).success, true)
assert.equal(PublishingGenericActionSchema.safeParse({ ...prepare, draftVersion: '2' }).success, false)
console.log(JSON.stringify({ passed: true, cases: invalid.length + 4, providerCalls: 0, writes: 0 }))
