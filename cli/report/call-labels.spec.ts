import { expect, test } from 'bun:test'

import type { ProcessEvent } from '../../hooks/process/event'
import { EventCodec } from '../viewer/client/event-codec'
import { CallLabels } from './call-labels'

const call = (id: string, call_hash?: string): ProcessEvent => ({ id, ...(call_hash === undefined ? {} : { call_hash }) }) as ProcessEvent

test('the same call keeps the same label, no hash is left, and the events given are not changed', () => {
  const a = '0123456789abcdef'
  const b = 'fedcba9876543210'
  const events = [call('1', a), call('2'), call('3', b), call('4', a)]
  const labels = new CallLabels()
  expect(labels.of(events).map((e) => e.call_hash)).toEqual(['c1', undefined, 'c2', 'c1'])
  expect(labels.of([call('5', b)])[0]!.call_hash).toBe('c2')
  expect(events[0]!.call_hash).toBe(a)
})

test('a label comes through the packing of the page', () => {
  const [back] = EventCodec.decode(EventCodec.encode(new CallLabels().of([call('1', '0123456789abcdef')])))
  expect(back!.call_hash).toBe('c1')
})
