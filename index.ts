import * as pulumi from "@pulumi/pulumi";
import * as aws from "@pulumi/aws";
import * as random from "@pulumi/random";

const config = new pulumi.Config();
const region = aws.config.region || "ap-south-1";

// ============================================================================
// VPC & NETWORKING
// ============================================================================

// Create VPC named "jumbo"
const vpc = new aws.ec2.Vpc("jumbo", {
  cidrBlock: "10.0.0.0/16",
  enableDnsHostnames: true,
  enableDnsSupport: true,
  tags: {
    Name: "jumbo",
  },
});

// Internet Gateway
const igw = new aws.ec2.InternetGateway("jumbo-igw", {
  vpcId: vpc.id,
  tags: {
    Name: "jumbo-igw",
  },
});

// Get the default (main) route table created with VPC
const mainRouteTable = vpc.mainRouteTableId.apply((id) =>
  aws.ec2.getRouteTable({ routeTableId: id })
);

// Add default route to IGW in main route table (for public subnets)
const publicRoute = new aws.ec2.Route("public-route", {
  routeTableId: mainRouteTable.apply((rt) => rt.id),
  destinationCidrBlock: "0.0.0.0/0",
  gatewayId: igw.id,
});

// Private route table
const privateRouteTable = new aws.ec2.RouteTable("private-rt", {
  vpcId: vpc.id,
  tags: {
    Name: "private-rt",
  },
});

// ============================================================================
// SUBNETS ACROSS 3 AZs
// ============================================================================

const azs = ["ap-south-1a", "ap-south-1b", "ap-south-1c"];

// Public subnets
const publicSubnets = azs.map(
  (az, index) =>
    new aws.ec2.Subnet(`public-subnet-${az}`, {
      vpcId: vpc.id,
      cidrBlock: `10.0.${index}.0/24`,  //256 
      availabilityZone: az,
      mapPublicIpOnLaunch: true,
      tags: {
        Name: `public-subnet-${az}`,
      },
    })
);

// Private subnets
const privateSubnets = azs.map(
  (az, index) =>
    new aws.ec2.Subnet(`private-subnet-${az}`, {
      vpcId: vpc.id,
      cidrBlock: `10.0.${10 + index}.0/24`,
      availabilityZone: az,
      tags: {
        Name: `private-subnet-${az}`,
      },
    })
);

// Associate public subnets with main (public) route table
publicSubnets.forEach((subnet, index) => {
  new aws.ec2.RouteTableAssociation(`public-rta-${index}`, {
    subnetId: subnet.id,
    routeTableId: mainRouteTable.apply((rt) => rt.id),
  });
});

// Associate private subnets with private route table
privateSubnets.forEach((subnet, index) => {
  new aws.ec2.RouteTableAssociation(`private-rta-${index}`, {
    subnetId: subnet.id,
    routeTableId: privateRouteTable.id,
  });
});

// ============================================================================
// NAT GATEWAY FOR PRIVATE SUBNET EGRESS
// ============================================================================

// Allocate Elastic IP for NAT Gateway
const natEip = new aws.ec2.Eip("nat-eip", {
  vpc: true,
  tags: {
    Name: "nat-eip",
  },
});

// Create NAT Gateway in first public subnet
const natGateway = new aws.ec2.NatGateway("nat-gw", {
  allocationId: natEip.id,
  subnetId: publicSubnets[0].id,
  tags: {
    Name: "nat-gw",
  },
});

// Add route for private subnets to NAT Gateway
const privateNatRoute = new aws.ec2.Route("private-nat-route", {
  routeTableId: privateRouteTable.id,
  destinationCidrBlock: "0.0.0.0/0",
  natGatewayId: natGateway.id,
});

// ============================================================================
// SECURITY GROUPS
// ============================================================================

// Security group for EC2
const ec2SecurityGroup = new aws.ec2.SecurityGroup("ec2-sg", {
  vpcId: vpc.id,
  description: "Security group for EC2 hello-world instance",
  ingress: [
    {
      protocol: "tcp",
      fromPort: 80,
      toPort: 80,
      cidrBlocks: ["0.0.0.0/0"], // Allow API Gateway over internet
    },
    {
      protocol: "tcp",
      fromPort: 80,
      toPort: 80,
      cidrBlocks: ["10.0.0.0/16"], // Allow from VPC (Lambda)
    },
  ],
  egress: [
    {
      protocol: "-1",
      fromPort: 0,
      toPort: 0,
      cidrBlocks: ["0.0.0.0/0"], //Allow all outbound traffic
    },
  ],
  tags: {
    Name: "ec2-sg",
  },
});

// Security group for Lambda
const lambdaSecurityGroup = new aws.ec2.SecurityGroup("lambda-sg", {
  vpcId: vpc.id,
  description: "Security group for Lambda function",
  ingress: [],
  egress: [
    {
      protocol: "-1",
      fromPort: 0,
      toPort: 0,
      cidrBlocks: ["0.0.0.0/0"],
    },
  ],
  tags: {
    Name: "lambda-sg",
  },
});

// Security group for RDS
const rdsSecurityGroup = new aws.ec2.SecurityGroup("rds-sg", {
  vpcId: vpc.id,
  description: "Security group for RDS PostgreSQL",
  ingress: [
    {
      protocol: "tcp",
      fromPort: 5432,
      toPort: 5432,
      securityGroups: [lambdaSecurityGroup.id],
    },
    {
      protocol: "tcp",
      fromPort: 5432,
      toPort: 5432,
      securityGroups: [ec2SecurityGroup.id],
    },
  ],
  egress: [
    {
      protocol: "-1",
      fromPort: 0,
      toPort: 0,
      cidrBlocks: ["0.0.0.0/0"],
    },
  ],
  tags: {
    Name: "rds-sg",
  },
});

// ============================================================================
// RDS POSTGRESQL DATABASE
// ============================================================================

// Create DB subnet group for RDS
const dbSubnetGroup = new aws.rds.SubnetGroup("rds-subnet-group", {
  subnetIds: privateSubnets.map((s) => s.id),
  tags: {
    Name: "rds-subnet-group",
  },
});

// Securely generate a database password
const dbPassword = new random.RandomPassword("jumbo-db-password", {
  length: 16,
  special: false, // PostgreSQL sometimes has issues with special chars in URLs
});

// RDS Instance
const rdsInstance = new aws.rds.Instance("jumbo-postgres", {
  engine: "postgres",
  engineVersion: "14",
  instanceClass: "db.t3.micro",
  allocatedStorage: 20,
  dbName: "jumbodb",
  username: "jumbouser",
  password: dbPassword.result,
  dbSubnetGroupName: dbSubnetGroup.name,
  vpcSecurityGroupIds: [rdsSecurityGroup.id],
  skipFinalSnapshot: true,
  multiAz: false,
  publiclyAccessible: false,
  tags: {
    Name: "jumbo-postgres",
  },
});

// ============================================================================
// EC2 INSTANCE WITH DOCKER HELLO-WORLD
// ============================================================================

// Get latest Amazon Linux 2 AMI
const ami = aws.ec2.getAmi({
  filters: [
    { name: "name", values: ["amzn2-ami-hvm-*-x86_64-gp2"] },
    { name: "root-device-type", values: ["ebs"] },
  ],
  owners: ["amazon"],
  mostRecent: true,
});

// User data script to install Docker and run hello-world container
const userDataScript = `#!/bin/bash
set -e

# Update system
yum update -y
yum install -y docker

# Start Docker
systemctl start docker
systemctl enable docker

# Run nginx hello-world container
docker run -d --name hello-world -p 80:80 nginxdemos/hello:latest

# Enable port 80 in firewall if needed
amazon-linux-extras install -y docker
`;

// EC2 instance in public subnet
const ec2Instance = new aws.ec2.Instance("jumbo-ec2", {
  instanceType: "t3.micro",
  vpcSecurityGroupIds: [ec2SecurityGroup.id],
  subnetId: publicSubnets[0].id,
  ami: ami.then((a) => a.id),
  userData: userDataScript,
  associatePublicIpAddress: true,
  tags: {
    Name: "jumbo-ec2",
  },
});

// ============================================================================
// LAMBDA FUNCTION FOR REACHABILITY CHECKS
// ============================================================================

// Create Lambda execution role
const lambdaRole = new aws.iam.Role("lambda-role", {
  assumeRolePolicy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Action: "sts:AssumeRole",
        Effect: "Allow",
        Principal: {
          Service: "lambda.amazonaws.com",
        },
      },
    ],
  }),
});

// Attach VPC execution policy
const vpcExecutionPolicy = new aws.iam.RolePolicyAttachment(
  "lambda-vpc-policy",
  {
    role: lambdaRole.name,
    policyArn:
      "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole",
  }
);

// Lambda function - using AssetArchive to include node_modules
const lambdaFunction = new aws.lambda.Function(
  "jumbo-lambda",
  {
    runtime: "nodejs18.x",
    role: lambdaRole.arn,
    handler: "index.handler",
    code: new pulumi.asset.AssetArchive({
      ".": new pulumi.asset.FileArchive("./lambda"),
    }),
    vpcConfig: {
      subnetIds: privateSubnets.map((s) => s.id),
      securityGroupIds: [lambdaSecurityGroup.id],
    },
    environment: {
      variables: {
        RDS_HOST: rdsInstance.endpoint.apply((e) => e.split(":")[0]),
        RDS_PASSWORD: dbPassword.result,
        EC2_ENDPOINT: pulumi.interpolate`http://${ec2Instance.privateIp}`,
      },
    },
    timeout: 30,
    memorySize: 256,
    publish: true, // Publish a version for the alias to point to
    tags: {
      Name: "jumbo-lambda",
    },
  },
  { dependsOn: [vpcExecutionPolicy] }
);

// Create Lambda Alias named after the deployed version (v1, v2, v3...)
const lambdaAlias = new aws.lambda.Alias("lambda-alias", {
  functionName: lambdaFunction.name,
  functionVersion: lambdaFunction.version,
  name: lambdaFunction.version.apply((v) => `v${v}`),
});

// ============================================================================
// API GATEWAY
// ============================================================================

// Create HTTP API
const api = new aws.apigatewayv2.Api("jumbo-api", {
  protocolType: "HTTP",
  tags: {
    Name: "jumbo-api",
  },
});

// Lambda integration
const lambdaIntegration = new aws.apigatewayv2.Integration(
  "lambda-integration",
  {
    apiId: api.id,
    integrationType: "AWS_PROXY",
    integrationMethod: "POST",
    integrationUri: lambdaAlias.arn,  //Point API Gateway to the Alias instead of $LATEST
    payloadFormatVersion: "2.0",
  }
);

// EC2 integration
const ec2Integration = new aws.apigatewayv2.Integration(
  "ec2-integration",
  {
    apiId: api.id,
    integrationType: "HTTP_PROXY",
    integrationMethod: "GET",
    integrationUri: pulumi.interpolate`http://${ec2Instance.publicIp}`,
  }
);

// Route for GET /lambda
const lambdaRoute = new aws.apigatewayv2.Route("lambda-route", {
  apiId: api.id,
  routeKey: "GET /lambda",
  target: pulumi.interpolate`integrations/${lambdaIntegration.id}`,
});

// $default route - catches all other paths and sends to Lambda
const defaultRoute = new aws.apigatewayv2.Route("default-route", {
  apiId: api.id,
  routeKey: "$default",
  target: pulumi.interpolate`integrations/${lambdaIntegration.id}`,
});

// Route for /ec2
const ec2Route = new aws.apigatewayv2.Route("ec2-route", {
  apiId: api.id,
  routeKey: "GET /ec2",
  target: pulumi.interpolate`integrations/${ec2Integration.id}`,
});

// Create stage
const stage = new aws.apigatewayv2.Stage("dev", {
  apiId: api.id,
  name: "dev",
  autoDeploy: true,
});

// Lambda permission for API Gateway
const lambdaPermission = new aws.lambda.Permission("api-lambda-permission", {
  action: "lambda:InvokeFunction",
  function: lambdaAlias.arn, //Grant invoke permissions specifically to the Alias
  principal: "apigateway.amazonaws.com",
  sourceArn: api.executionArn.apply((arn) => arn + "/*/*"),
});

// ============================================================================
// API GATEWAY REGIONAL CUSTOM DOMAIN ( )
// ============================================================================

// const customDomain = new aws.apigatewayv2.DomainName("jumbo-custom-domain", {
//   domainName: "jumbo.vishnurathore.in",
//   domainNameConfiguration: {
//     certificateArn: "arn:aws:acm:ap-south-1:781436989197:certificate/238a2fff-2f24-486a-ad83-4e8f609dc208",
//     endpointType: "REGIONAL",
//     securityPolicy: "TLS_1_2",
//   },
// });

// const apiMapping = new aws.apigatewayv2.ApiMapping("jumbo-api-mapping", {
//   apiId: api.id,
//   domainName: customDomain.id,
//   stage: stage.id,
// });

// const dnsRecord = new aws.route53.Record("jumbo-dns", {
//   zoneId: "Z09193273PKIUQ4MUX8R0",
//   name: "jumbo.vishnurathore.in",
//   type: "A",
//   aliases: [{
//     name: customDomain.domainNameConfiguration.targetDomainName,
//     zoneId: customDomain.domainNameConfiguration.hostedZoneId,
//     evaluateTargetHealth: false,
//   }],
// });

// ============================================================================
// OUTPUTS
// ============================================================================

export const vpcId = vpc.id;
export const ec2PublicIp = ec2Instance.publicIp;
export const rdsEndpoint = rdsInstance.endpoint;
export const apiEndpoint = stage.invokeUrl;
// export const customDomainUrl = pulumi.interpolate`https://${customDomain.domainName}`;
export const lambdaFunctionName = lambdaFunction.name;
export const lambdaVersion = lambdaFunction.version;
export const lambdaAliasName = lambdaAlias.name;
export const dbPasswordOutput = pulumi.secret(dbPassword.result);
