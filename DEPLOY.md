# Deploy Sieora in Cape Town

Nothing in this repository creates AWS resources. `infra/` is an AWS CDK app. `cdk synth` only writes a CloudFormation template. The deploy workflow is manual and stops until a GitHub OIDC role exists. Do not put long-lived AWS keys in GitHub.

## What this stack is

Region: `af-south-1` only.

App Runner is not used. It is not available in Africa (Cape Town), and AWS closed App Runner to new customers on 30 April 2026. The web app is a container on **ECS Fargate** behind an **Application Load Balancer**. EventBridge runs a second Fargate task on a schedule (`rate(1 hour)` by default) for sync, guardrails, and draft queueing. **RDS Postgres 16.8** holds the data. **Secrets Manager** holds OAuth client credentials, the Nango key, and optional direct model API keys. The task role may call **Amazon Bedrock**. There is no Bedrock API key.

Default model ids (override with CDK context `ergoModelId` and `claudeModelId`, or the env vars below):

| Role | Inference profile |
| --- | --- |
| Primary | `global.amazon.ergo-1.0` |
| Fallback | `global.anthropic.claude-sonnet-4-5-20250929-v1:0` |

Ergo is only available through a cross-Region inference profile. Cape Town can call the **global** profile. The base id `amazon.ergo-1.0` is not invoked. Global routing can leave the Region. Do not use it if invoice text must stay in South Africa.

## What Daniel provides

1. **AWS account** with Africa (Cape Town) enabled, and permission to bootstrap CDK once. The account id is read from those credentials at deploy time. A placeholder account is used only for `cdk synth`.
2. **Bedrock model access** in that account, from `af-south-1`:
   - Amazon Ergo, global profile `global.amazon.ergo-1.0`.
   - Anthropic Claude Sonnet 4.5, global profile `global.anthropic.claude-sonnet-4-5-20250929-v1:0`. Anthropic requires a one-time use-case submission in the Bedrock model catalog (or `PutUseCaseForModelAccess`).
3. **Domain** (when you want HTTPS): a hostname you control, and an **ACM certificate ARN in `af-south-1`** for that hostname. Pass both as `-c domainName=...` and `-c certificateArn=...`. Until both are set, the load balancer listens on HTTP only and sign-in cookies are not marked Secure, so a browser can log in for a smoke test. Register the OAuth redirect URLs at each provider after the hostname exists. They are:
   - `https://<domain>/api/oauth/quickbooks/callback`
   - `https://<domain>/api/oauth/gmail/callback`
   - `https://<domain>/api/oauth/xero/callback`
   - `https://<domain>/api/oauth/sage/callback`
   - `https://<domain>/api/oauth/microsoft365/callback`
4. **DNS**: an alias or CNAME from the hostname to the `LoadBalancerDns` stack output.
5. **Secrets** (the stack creates the secret shells; values start empty). RDS generates its own password. You do not invent `DATABASE_URL`.

   `sieora/oauth` JSON:

   ```json
   {
     "QBO_CLIENT_ID": "",
     "QBO_CLIENT_SECRET": "",
     "GOOGLE_CLIENT_ID": "",
     "GOOGLE_CLIENT_SECRET": "",
     "XERO_CLIENT_ID": "",
     "XERO_CLIENT_SECRET": "",
     "SAGE_CLIENT_ID": "",
     "SAGE_CLIENT_SECRET": "",
     "MS_CLIENT_ID": "",
     "MS_CLIENT_SECRET": ""
   }
   ```

   `sieora/nango` JSON: `{ "NANGO_SECRET_KEY": "" }`. Leave it empty to keep sandbox connectors.

   `sieora/model` JSON: `{ "ANTHROPIC_API_KEY": "", "OPENAI_API_KEY": "" }`. Leave both empty while `LLM_PROVIDER=bedrock`. Fill them only if you switch the provider off Bedrock.

   Example (repeat per secret, and keep the `generated` key the stack already stored):

   ```bash
   aws secretsmanager get-secret-value --region af-south-1 --secret-id sieora/oauth --query SecretString --output text
   aws secretsmanager put-secret-value --region af-south-1 --secret-id sieora/oauth --secret-string file://oauth.json
   ```

6. **GitHub repository variable** `AWS_DEPLOY_ROLE_ARN`, set to the `GitHubDeployRoleArn` output after the first deploy. That role is assumed with GitHub OIDC. Do not create an IAM access key for Actions.

The GitHub OIDC subject is `repo:Sieora-ai/sieora.agents:*`. The deploy role uses `AdministratorAccess` so CDK can update the stack, including itself. Tighten that policy after the first successful deploy if you want a narrower role.

## First deploy (from your laptop)

These commands are not run by CI.

```bash
cd infra
npm ci
npx cdk bootstrap aws://ACCOUNT_ID/af-south-1
npx cdk deploy SieoraStack
```

Add `-c domainName=app.example.com -c certificateArn=arn:aws:acm:af-south-1:ACCOUNT_ID:certificate/CERT_ID` when the certificate is issued. Add `-c ergoModelId=... -c claudeModelId=...` to change models. Add `-c workerSchedule='cron(0 6 * * ? *)'` to change the worker schedule. Expressions must be `rate(...)` or `cron(...)`.

CDK builds the Docker image and pushes it during deploy. The image is `linux/amd64`.

## Later deploys

In GitHub: Actions → Deploy → Run workflow. It fails until `AWS_DEPLOY_ROLE_ARN` is set. It does not run on push.

## Seed

After the service is healthy, run the same image once with the `seed` command. Use the stack outputs `ClusterName`, `WorkerTaskDefinition`, `PrivateSubnetIds`, and `WorkerSecurityGroupId`:

```bash
aws ecs run-task --region af-south-1 \
  --cluster "$CLUSTER" \
  --task-definition "$WORKER_TASK_DEFINITION" \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$WORKER_SG],assignPublicIp=DISABLED}" \
  --overrides '{"containerOverrides":[{"name":"worker","command":["seed"]}]}'
```

The web container applies the schema on startup (`prisma db push`). Seed is separate so a restart does not duplicate demo history. Demo sign-in is still the seeded user list.

## Runtime model settings

The task environment sets:

- `LLM_PROVIDER=bedrock`
- `BEDROCK_REGION=af-south-1`
- `BEDROCK_ERGO_MODEL_ID` and `BEDROCK_CLAUDE_MODEL_ID`

If Ergo errors, the app calls the Claude profile. If that also errors, the drafter uses the deterministic template. Unset `LLM_PROVIDER` locally to stay on the template without AWS credentials.

## Not done here

No account, hosted zone, certificate, secret value, or Bedrock use-case form is created by this repo. RDS deletion protection is on. Empty the protection flag before deleting the database. The NAT gateway is there so private tasks can reach ECR, Secrets Manager, and Bedrock.
