import { configureBucket, readBucketConfiguration } from "../configure-bucket.js";

async function main() {
  const result = await configureBucket();
  const readback = await readBucketConfiguration();
  console.log(
    JSON.stringify(
      {
        ...result,
        readback,
      },
      null,
      2,
    ),
  );
  if (!result.lifecycleApplied) process.exitCode = 1;
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});