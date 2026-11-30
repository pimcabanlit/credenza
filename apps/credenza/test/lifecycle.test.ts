import { describe, expect, it, vi } from 'vitest';
import { InvocationErrorCode } from '@forge/events';
import { queueOnLifecycle } from '../src/lifecycle';

describe('the install and upgrade trigger', () => {
  it('queues the schema migration', async () => {
    const queue = vi.fn(async () => 'job-1');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await queueOnLifecycle({}, queue)).toBeUndefined();
    expect(queue).toHaveBeenCalledWith('LIFECYCLE');
  });

  it('asks the platform to retry after 5, 25, 125 and 625 seconds when the queue refuses', async () => {
    const queue = vi.fn(async () => {
      throw new Error('queue unavailable');
    });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const waits: number[] = [];
    for (const retryCount of [0, 1, 2, 3]) {
      const result = await queueOnLifecycle({ retryContext: { retryCount } }, queue);
      expect(result).toMatchObject({ _retry: true, retryOptions: { retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST } });
      waits.push((result as unknown as { retryOptions: { retryAfter: number } }).retryOptions.retryAfter);
    }
    expect(waits).toEqual([5, 25, 125, 625]);
  });
});
