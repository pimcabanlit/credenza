// The sample content's record, one Forge KVS entry: where the admin asked for it, who and when, the
// pages, and the exception numbers Credenza has made tickets for. The numbers are kept because Jira's
// search index can lag a create by a few seconds, so the next step would not yet see the tickets the
// last one made. Only the admin page's step writes it, one step at a time.

import { kvs } from '@forge/kvs';
import type { SampleRecord } from '../shared/sample';

const KEY = 'credenza:sample';

export interface SampleStore {
  read: () => Promise<SampleRecord | null>;
  save: (record: SampleRecord) => Promise<void>;
}

export const kvsSampleStore: SampleStore = {
  read: async () => (await kvs.get<SampleRecord>(KEY)) ?? null,
  save: (record) => kvs.set<SampleRecord>(KEY, record),
};
