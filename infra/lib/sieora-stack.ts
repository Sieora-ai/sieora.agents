import path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecrAssets from "aws-cdk-lib/aws-ecr-assets";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as ecsPatterns from "aws-cdk-lib/aws-ecs-patterns";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as rds from "aws-cdk-lib/aws-rds";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";
import defaults from "../../bedrock-models.json";

export type SieoraStackProps = cdk.StackProps & {
  ergoModelId?: string;
  claudeModelId?: string;
  domainName?: string;
  certificateArn?: string;
  workerSchedule?: string;
  githubRepo?: string;
  qboEnvironment?: string;
};

const OAUTH_KEYS = [
  "QBO_CLIENT_ID",
  "QBO_CLIENT_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "XERO_CLIENT_ID",
  "XERO_CLIENT_SECRET",
  "SAGE_CLIENT_ID",
  "SAGE_CLIENT_SECRET",
  "MS_CLIENT_ID",
  "MS_CLIENT_SECRET",
] as const;

/**
 * Cape Town (af-south-1) stack.
 *
 * App Runner is not used. It is not available in af-south-1, and AWS closed
 * it to new customers on 30 April 2026. The web app runs as a container on
 * ECS Fargate behind an Application Load Balancer. A second Fargate task,
 * started by EventBridge, runs the sync / guardrail / draft worker.
 *
 * This file only defines resources. Nothing here is applied without `cdk deploy`.
 */
export class SieoraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SieoraStackProps = {}) {
    super(scope, id, props);

    const ergoModelId = props.ergoModelId || defaults.ergoModelId;
    const claudeModelId = props.claudeModelId || defaults.claudeModelId;
    const workerSchedule = props.workerSchedule || "rate(1 hour)";
    const githubRepo = props.githubRepo || "Sieora-ai/sieora.agents";
    const qboEnvironment = props.qboEnvironment || "sandbox";
    const https = Boolean(props.domainName && props.certificateArn);

    if (!/^rate\(.+\)$/.test(workerSchedule) && !/^cron\(.+\)$/.test(workerSchedule)) {
      throw new Error(`workerSchedule must be a rate() or cron() expression, got "${workerSchedule}"`);
    }

    const vpc = new ec2.Vpc(this, "Vpc", {
      availabilityZones: ["af-south-1a", "af-south-1b"],
      natGateways: 1,
      subnetConfiguration: [
        { name: "public", subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: "private", subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
      ],
    });

    const dbSecurityGroup = new ec2.SecurityGroup(this, "DbSecurityGroup", {
      vpc,
      description: "Postgres for Sieora",
      allowAllOutbound: false,
    });

    const database = new rds.DatabaseInstance(this, "Postgres", {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16_8 }),
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MICRO),
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [dbSecurityGroup],
      credentials: rds.Credentials.fromGeneratedSecret("sieora"),
      databaseName: "sieora",
      allocatedStorage: 20,
      maxAllocatedStorage: 100,
      storageType: rds.StorageType.GP3,
      storageEncrypted: true,
      multiAz: false,
      publiclyAccessible: false,
      backupRetention: cdk.Duration.days(7),
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.SNAPSHOT,
    });

    const oauthSecret = placeholderSecret(this, "Oauth", "sieora/oauth", OAUTH_KEYS, "OAuth client ids and secrets. Replace the empty values before connecting a ledger or mailbox.");
    const nangoSecret = placeholderSecret(this, "Nango", "sieora/nango", ["NANGO_SECRET_KEY"], "Nango secret key. Leave empty to keep sandbox connectors only.");
    const modelSecret = placeholderSecret(
      this,
      "ModelKeys",
      "sieora/model",
      ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"],
      "Direct Anthropic and OpenAI keys. Bedrock does not read these. Leave empty when LLM_PROVIDER=bedrock.",
    );

    const image = new ecrAssets.DockerImageAsset(this, "Image", {
      directory: path.join(__dirname, "../.."),
      file: "Dockerfile",
      platform: ecrAssets.Platform.LINUX_AMD64,
    });

    const cluster = new ecs.Cluster(this, "Cluster", {
      vpc,
      containerInsightsV2: ecs.ContainerInsights.ENABLED,
    });

    const executionRole = new iam.Role(this, "ExecutionRole", {
      assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
      description: "Pulls the Sieora image and injects Secrets Manager values.",
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AmazonECSTaskExecutionRolePolicy")],
    });
    const taskRole = new iam.Role(this, "TaskRole", {
      assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
      description: "Lets the web and worker tasks call Amazon Bedrock. No static model keys.",
    });
    taskRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "BedrockInvoke",
        actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
        resources: bedrockResources(this.region, this.account, [ergoModelId, claudeModelId]),
      }),
    );

    for (const secret of [oauthSecret, nangoSecret, modelSecret, database.secret]) {
      if (!secret) throw new Error("RDS did not create a credentials secret.");
      secret.grantRead(executionRole);
    }

    const webLogs = new logs.LogGroup(this, "WebLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    const workerLogs = new logs.LogGroup(this, "WorkerLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    webLogs.grantWrite(executionRole);
    workerLogs.grantWrite(executionRole);

    const modelEnvironment: Record<string, string> = {
      NODE_ENV: "production",
      PORT: "3000",
      LLM_PROVIDER: "bedrock",
      BEDROCK_REGION: this.region,
      AWS_REGION: this.region,
      BEDROCK_ERGO_MODEL_ID: ergoModelId,
      BEDROCK_CLAUDE_MODEL_ID: claudeModelId,
      WORKER_ACTOR: "scheduler",
      QBO_ENVIRONMENT: qboEnvironment,
      NANGO_HOST: "https://api.nango.dev",
      MS_TENANT: "common",
    };

    const sharedSecrets: Record<string, ecs.Secret> = {
      DB_HOST: ecs.Secret.fromSecretsManager(database.secret!, "host"),
      DB_PORT: ecs.Secret.fromSecretsManager(database.secret!, "port"),
      DB_USER: ecs.Secret.fromSecretsManager(database.secret!, "username"),
      DB_PASSWORD: ecs.Secret.fromSecretsManager(database.secret!, "password"),
      DB_NAME: ecs.Secret.fromSecretsManager(database.secret!, "dbname"),
      NANGO_SECRET_KEY: ecs.Secret.fromSecretsManager(nangoSecret, "NANGO_SECRET_KEY"),
      ANTHROPIC_API_KEY: ecs.Secret.fromSecretsManager(modelSecret, "ANTHROPIC_API_KEY"),
      OPENAI_API_KEY: ecs.Secret.fromSecretsManager(modelSecret, "OPENAI_API_KEY"),
    };
    for (const key of OAUTH_KEYS) {
      sharedSecrets[key] = ecs.Secret.fromSecretsManager(oauthSecret, key);
    }

    const certificate = props.certificateArn
      ? acm.Certificate.fromCertificateArn(this, "Certificate", props.certificateArn)
      : undefined;

    const service = new ecsPatterns.ApplicationLoadBalancedFargateService(this, "Web", {
      cluster,
      cpu: 1024,
      memoryLimitMiB: 2048,
      desiredCount: 1,
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
      assignPublicIp: false,
      publicLoadBalancer: true,
      taskSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      healthCheckGracePeriod: cdk.Duration.seconds(300),
      circuitBreaker: { rollback: true },
      protocol: https ? elbv2.ApplicationProtocol.HTTPS : elbv2.ApplicationProtocol.HTTP,
      certificate: https ? certificate : undefined,
      redirectHTTP: https,
      taskImageOptions: {
        image: ecs.ContainerImage.fromDockerImageAsset(image),
        containerName: "web",
        containerPort: 3000,
        family: "sieora-web",
        taskRole,
        executionRole,
        environment: {
          ...modelEnvironment,
          COOKIE_SECURE: https ? "true" : "false",
        },
        secrets: sharedSecrets,
        logDriver: ecs.LogDrivers.awsLogs({ streamPrefix: "web", logGroup: webLogs }),
      },
    });
    service.targetGroup.configureHealthCheck({
      path: "/api/health",
      healthyHttpCodes: "200",
      interval: cdk.Duration.seconds(30),
      timeout: cdk.Duration.seconds(5),
      healthyThresholdCount: 2,
      unhealthyThresholdCount: 5,
    });

    const baseUrl = https
      ? `https://${props.domainName}`
      : cdk.Fn.join("", ["http://", service.loadBalancer.loadBalancerDnsName]);
    const webContainer = service.taskDefinition.defaultContainer;
    if (!webContainer) throw new Error("Web task is missing its container.");
    webContainer.addEnvironment("APP_BASE_URL", baseUrl);
    for (const [name, suffix] of [
      ["QBO_REDIRECT_URI", "/api/oauth/quickbooks/callback"],
      ["GOOGLE_REDIRECT_URI", "/api/oauth/gmail/callback"],
      ["XERO_REDIRECT_URI", "/api/oauth/xero/callback"],
      ["SAGE_REDIRECT_URI", "/api/oauth/sage/callback"],
      ["MS_REDIRECT_URI", "/api/oauth/microsoft365/callback"],
    ] as const) {
      webContainer.addEnvironment(name, cdk.Fn.join("", [baseUrl, suffix]));
    }

    database.connections.allowDefaultPortFrom(service.service, "Web tasks");

    const workerSecurityGroup = new ec2.SecurityGroup(this, "WorkerSecurityGroup", {
      vpc,
      description: "Scheduled sync, guardrail, and draft worker",
      allowAllOutbound: true,
    });
    database.connections.allowDefaultPortFrom(workerSecurityGroup, "Worker tasks");

    const workerTask = new ecs.FargateTaskDefinition(this, "WorkerTask", {
      family: "sieora-worker",
      cpu: 512,
      memoryLimitMiB: 1024,
      taskRole,
      executionRole,
    });
    workerTask.addContainer("worker", {
      image: ecs.ContainerImage.fromDockerImageAsset(image),
      command: ["worker"],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: "worker", logGroup: workerLogs }),
      environment: modelEnvironment,
      secrets: sharedSecrets,
    });

    new events.Rule(this, "WorkerSchedule", {
      description: "Run Sieora sync, guardrails, and draft queue.",
      schedule: events.Schedule.expression(workerSchedule),
      targets: [
        new targets.EcsTask({
          cluster,
          taskDefinition: workerTask,
          subnetSelection: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
          securityGroups: [workerSecurityGroup],
          taskCount: 1,
        }),
      ],
    });

    const provider = new iam.OpenIdConnectProvider(this, "GitHubOidc", {
      url: "https://token.actions.githubusercontent.com",
      clientIds: ["sts.amazonaws.com"],
      thumbprints: ["6938fd4d98bab03faadb97b34396831e3780aea1", "1c58a3a8518e8759bf075b76b750d4f2df264fcd"],
    });
    const deployRole = new iam.Role(this, "GitHubDeployRole", {
      assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        },
        StringLike: {
          "token.actions.githubusercontent.com:sub": `repo:${githubRepo}:*`,
        },
      }),
      description: "GitHub Actions deploy role for Sieora. No long-lived access keys.",
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName("AdministratorAccess")],
    });

    const privateSubnets = vpc.selectSubnets({ subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS });

    new cdk.CfnOutput(this, "LoadBalancerDns", { value: service.loadBalancer.loadBalancerDnsName });
    new cdk.CfnOutput(this, "ImageUri", { value: image.imageUri });
    new cdk.CfnOutput(this, "DatabaseEndpoint", { value: database.dbInstanceEndpointAddress });
    new cdk.CfnOutput(this, "DatabaseSecretArn", { value: database.secret!.secretArn });
    new cdk.CfnOutput(this, "OauthSecretArn", { value: oauthSecret.secretArn });
    new cdk.CfnOutput(this, "NangoSecretArn", { value: nangoSecret.secretArn });
    new cdk.CfnOutput(this, "ModelSecretArn", { value: modelSecret.secretArn });
    new cdk.CfnOutput(this, "GitHubDeployRoleArn", { value: deployRole.roleArn });
    new cdk.CfnOutput(this, "ClusterName", { value: cluster.clusterName });
    new cdk.CfnOutput(this, "WorkerTaskDefinition", { value: workerTask.taskDefinitionArn });
    new cdk.CfnOutput(this, "WorkerSecurityGroupId", { value: workerSecurityGroup.securityGroupId });
    new cdk.CfnOutput(this, "PrivateSubnetIds", { value: cdk.Fn.join(",", privateSubnets.subnetIds) });
    new cdk.CfnOutput(this, "ErgoModelId", { value: ergoModelId });
    new cdk.CfnOutput(this, "ClaudeModelId", { value: claudeModelId });
  }
}

function placeholderSecret(
  scope: Construct,
  id: string,
  secretName: string,
  keys: readonly string[],
  description: string,
): secretsmanager.Secret {
  const template = Object.fromEntries(keys.map((key) => [key, ""]));
  return new secretsmanager.Secret(scope, id, {
    secretName,
    description,
    generateSecretString: {
      secretStringTemplate: JSON.stringify(template),
      generateStringKey: "generated",
      excludePunctuation: true,
    },
  });
}

function bedrockResources(region: string, account: string, modelIds: string[]): string[] {
  const resources = new Set<string>();
  for (const modelId of modelIds) {
    const foundation = modelId.replace(/^(global|us|eu|apac)\./, "");
    resources.add(`arn:aws:bedrock:${region}:${account}:inference-profile/${modelId}`);
    resources.add(`arn:aws:bedrock:*:${account}:inference-profile/${modelId}`);
    resources.add(`arn:aws:bedrock:::foundation-model/${foundation}`);
    resources.add(`arn:aws:bedrock:*::foundation-model/${foundation}`);
  }
  return [...resources];
}
