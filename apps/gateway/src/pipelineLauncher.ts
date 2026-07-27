import { createPipelineJobId, createQueue, createRedisConnection, queueNames } from "@adforge/queue";

export type PipelineLaunchInput = {
  campaignId: string;
  corpusIds: string[];
};

export type PipelineLauncher = {
  launch(input: PipelineLaunchInput): Promise<void>;
  close(): Promise<void>;
};

export function createBullMqPipelineLauncher(redisUrl = process.env.REDIS_URL): PipelineLauncher {
  const connection = createRedisConnection(redisUrl);
  const patternsQueue = createQueue(queueNames.llmPatterns, connection);

  return {
    async launch(input) {
      await patternsQueue.add(queueNames.llmPatterns, {
        campaignId: input.campaignId,
        corpusIds: input.corpusIds.length > 0 ? input.corpusIds : ["owner-reference-1"]
      }, {
        jobId: createPipelineJobId(input.campaignId, queueNames.llmPatterns)
      });
    },

    async close() {
      await patternsQueue.close();
      await connection.quit();
    }
  };
}

export function createNoopPipelineLauncher(): PipelineLauncher {
  return {
    async launch() {
      return undefined;
    },
    async close() {
      return undefined;
    }
  };
}
