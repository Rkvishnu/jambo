# Jumbo DevOps Take-Home Assignment

Complete AWS infrastructure provisioning using Pulumi (TypeScript) demonstrating VPC setup, security groups, and service reachability.

## Architecture

```
Client
  ↓
API Gateway
  ├─ GET /ec2 → EC2 (hello-world Docker)
  └─ GET /lambda → Lambda (reachability checker)
    ├─ → RDS PostgreSQL
    ├─ → EC2 hello-world endpoint
    └─ → google.com
```

## Prerequisites

- AWS account with credentials configured for `ap-south-1` (Mumbai) region
- Node.js 18+ installed
- Pulumi CLI installed
- Pulumi stack configured

## Project Structure

```
jumbo/
├── index.ts              # Main Pulumi infrastructure code
├── lambda/               # Lambda function source code
│   ├── index.js
│   ├── package.json
│   └── node_modules/     # Dependencies (auto-installed)
├── package.json          # Main project dependencies
├── tsconfig.json         # TypeScript configuration
├── Pulumi.yaml           # Pulumi project config
└── Pulumi.dev.yaml       # Development stack config
```

## Quick Start

### 1. Setup

```bash
cd /Users/vishnu/Documents/jumbo
npm install
cd lambda && npm install && cd ..
```

### 2. Create Pulumi Stack

```bash
pulumi stack init dev
pulumi config set aws:region ap-south-1
```

### 3. Preview Infrastructure

```bash
pulumi preview
```

### 4. Deploy Infrastructure

```bash
pulumi up
```

This will:
- Create VPC "jumbo" with 6 subnets (3 public, 3 private) across 3 AZs
- Setup public and private route tables with NAT Gateway
- Deploy RDS PostgreSQL in private subnet
- Launch EC2 instance with Docker hello-world container
- Deploy Lambda function with reachability checks
- Setup API Gateway with /ec2 and /lambda routes

### 5. Test the Deployment

Once deployment completes, you'll see output including:

```
apiEndpoint: http://xxx.execute-api.ap-south-1.amazonaws.com
ec2PublicIp: 1.2.3.4
rdsEndpoint: jumbo-postgres-xxx.xxxxx.ap-south-1.rds.amazonaws.com:5432
lambdaFunctionName: jumbo-lambda
```

**Test EC2 endpoint:**
```bash
curl http://1.2.3.4/
```

**Test Lambda reachability checks:**
```bash
curl http://xxx.execute-api.ap-south-1.amazonaws.com/lambda
```

Expected response:
```json
{
  "rds": "ok",
  "ec2": "ok",
  "google": "ok",
  "timestamp": "2026-04-24T10:00:00.000Z"
}
```

### 6. Cleanup

```bash
pulumi destroy
```

This will safely remove all AWS resources created by the Pulumi stack.

## Milestones

### ✅ Milestone 1
- [x] VPC "jumbo" with public/private route tables and NAT Gateway
- [x] 6 subnets (3 public, 3 private) across 3 AZs
- [x] RDS PostgreSQL in private subnets
- [x] Lambda in VPC with connectivity to RDS and internet
- [x] API Gateway with /lambda route
- [x] Lambda reachability check: RDS + google.com

### ✅ Milestone 2
- [x] EC2 instance in public subnet with Docker hello-world
- [x] EC2 reachable from Lambda and RDS
- [x] API Gateway /ec2 route
- [x] Lambda reaches EC2 endpoint

### ✅ Milestone 3
- [x] Full end-to-end: GET /lambda returns all reachability results
- [x] Individual security groups for EC2, Lambda, RDS
- [x] Least-privilege security group rules
- [x] pulumi destroy cleanup

## Security Architecture

### Security Groups

1. **ALB Security Group** (`alb-sg`)
   - Ingress: HTTP (80), HTTPS (443) from 0.0.0.0/0
   - Egress: All traffic

2. **EC2 Security Group** (`ec2-sg`)
   - Ingress: HTTP (80) from ALB SG + VPC CIDR (10.0.0.0/16)
   - Egress: All traffic

3. **Lambda Security Group** (`lambda-sg`)
   - Ingress: None (no inbound traffic needed)
   - Egress: All traffic (for RDS, EC2, internet access)

4. **RDS Security Group** (`rds-sg`)
   - Ingress: PostgreSQL (5432) from Lambda SG + EC2 SG
   - Egress: All traffic

### Networking

- **VPC CIDR**: 10.0.0.0/16
- **Public Subnets**: 10.0.{0,1,2}.0/24 (one per AZ)
- **Private Subnets**: 10.0.{10,11,12}.0/24 (one per AZ)
- **NAT Gateway**: In public subnet for private egress
- **EC2**: In public subnet with auto-assigned public IP
- **Lambda**: In private subnets with NAT-based internet access
- **RDS**: In private subnets, no public IP

## Configuration

### Lambda Environment Variables

- `RDS_HOST`: RDS endpoint hostname
- `RDS_PASSWORD`: PostgreSQL password (should use AWS Secrets Manager in production)
- `EC2_ENDPOINT`: EC2 hello-world endpoint URL

### RDS Database

- **Engine**: PostgreSQL 14.7
- **Instance Class**: db.t3.micro
- **Database**: jumbodb
- **Username**: jumbouser
- **Password**: JumboPass123! (stored as plaintext - use Secrets Manager in production)
- **Skip Final Snapshot**: Enabled for easy cleanup

### EC2 Configuration

- **Instance Type**: t3.micro
- **AMI**: Latest Amazon Linux 2
- **Public IP**: Auto-assigned
- **Docker Container**: nginxdemos/hello on port 80

## Code Walkthrough

### VPC & Subnets

The VPC "jumbo" is created with CIDR 10.0.0.0/16. The main route table is configured as public by adding a route to the Internet Gateway. A separate private route table routes traffic to a NAT Gateway for private subnet egress.

### Security Groups

Each service (EC2, Lambda, RDS, ALB) gets its own security group with only necessary ingress rules. Lambda and EC2 have egress to internet for testing connectivity. RDS only accepts PostgreSQL connections from Lambda and EC2.

### Lambda Function

The Lambda function in [lambda/index.js](lambda/index.js) performs three checks:

1. **RDS Check**: Connects to PostgreSQL and runs `SELECT NOW()`
2. **EC2 Check**: Makes HTTP GET to EC2 hello-world endpoint
3. **Google Check**: Makes HTTPS GET to google.com

All checks run in parallel with 5-second timeouts. Results are returned as JSON with "ok" or error message.

### API Gateway

HTTP API Gateway exposes two routes:
- `GET /ec2` → HTTP Proxy to EC2 endpoint
- `GET /lambda` → AWS_PROXY to Lambda function

## Troubleshooting

### Lambda Timeout

If Lambda times out accessing RDS or EC2:
- Check security groups allow required ports
- Verify Lambda is in same VPC with RDS
- Confirm NAT Gateway is working for internet access

### EC2 Container Not Starting

SSH to EC2 and check Docker logs:
```bash
sudo docker logs hello-world
```

### RDS Connection Issues

Verify from Lambda:
```bash
psql -h <rds-endpoint> -U jumbouser -d jumbodb -c "SELECT 1"
```

## Next Steps / Bonus Features

- [ ] Custom domain routing (Route53 + CloudFront)
- [ ] Lambda alias "live" version
- [ ] AWS Secrets Manager for credentials
- [ ] CloudWatch alarms for monitoring
- [ ] VPC Flow Logs for troubleshooting
- [ ] Multi-AZ RDS with failover
