// The install and upgrade trigger: queue the schema migration and return at once; the consumer does
// the slow work. Forge sends avi:forge:upgraded:app only for a major version, so the pages also
// queue a migration they find missing (src/setup/service.ts).

import { InvocationError, InvocationErrorCode } from '@forge/events';
import { queueSchemaMigration } from './jobs/queue';
import { describeError } from './setup/status';

interface LifecycleEvent {
  retryContext?: { retryCount: number };
}

/** Forge calls this with the event and its context; the queue is not a parameter it could fill. */
export const handler = (event: LifecycleEvent): Promise<InvocationError | void> => queueOnLifecycle(event, queueSchemaMigration);

export async function queueOnLifecycle(event: LifecycleEvent, queue: typeof queueSchemaMigration): Promise<InvocationError | void> {
  try {
    const jobId = await queue('LIFECYCLE');
    console.log(`[credenza-lifecycle] Schema migration queued as job ${jobId}`);
  } catch (error) {
    // The platform retries a trigger up to 4 times: back off 5, 25, 125 and 625 seconds. If every
    // try fails, the first page opened queues the migration itself.
    const retryCount = event.retryContext?.retryCount ?? 0;
    console.log(`[credenza-lifecycle] Could not queue the schema migration: ${describeError(error)}`);
    return new InvocationError({ retryAfter: 5 ** (retryCount + 1), retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST });
  }
}
