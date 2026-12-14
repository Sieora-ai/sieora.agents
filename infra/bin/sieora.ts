#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { SieoraStack } from "../lib/sieora-stack";

const app = new cdk.App();

function contextString(key: string): string | undefined {
  const value = app.node.tryGetContext(key);
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const account = process.env.CDK_DEFAULT_ACCOUNT || process.env.AWS_ACCOUNT_ID || "111111111111";

new SieoraStack(app, "SieoraStack", {
  env: { account, region: "af-south-1" },
  description: "Sieora billing agent in Africa (Cape Town). Synth only until credentials exist.",
  ergoModelId: contextString("ergoModelId"),
  claudeModelId: contextString("claudeModelId"),
  domainName: contextString("domainName"),
  certificateArn: contextString("certificateArn"),
  workerSchedule: contextString("workerSchedule"),
  githubRepo: contextString("githubRepo"),
  qboEnvironment: contextString("qboEnvironment"),
});
