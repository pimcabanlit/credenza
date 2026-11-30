import { describe, expect, it } from 'vitest';
import { handler } from '../src/index';

// The manifest's resolver function is `index.handler`; this calls it the way Forge does when the
// page runs invoke('getText').
describe('resolver', () => {
  it('answers getText through the exported handler', async () => {
    const result = await handler({ call: { functionKey: 'getText', payload: { example: 'x' } }, context: {} });
    expect(result).toBe('Hello, world!');
  });

  it('rejects a function key it does not define', async () => {
    await expect(handler({ call: { functionKey: 'nope', payload: {} }, context: {} })).rejects.toThrow(
      "Resolver has no definition for 'nope'.",
    );
  });
});
