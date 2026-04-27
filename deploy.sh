#!/bin/bash
# Quick deployment guide for Jumbo DevOps Assignment

set -e

PROJECT_DIR="/Users/vishnu/Documents/jumbo"
cd "$PROJECT_DIR"

echo "=========================================="
echo "Jumbo DevOps - Quick Setup & Deploy"
echo "=========================================="
echo ""

# Step 1: Check prerequisites
echo "✓ Checking prerequisites..."
if ! command -v pulumi &> /dev/null; then
  echo "✗ Pulumi CLI not found. Install it at https://www.pulumi.com/docs/get-started/install/"
  exit 1
fi

if ! command -v node &> /dev/null; then
  echo "✗ Node.js not found. Install it at https://nodejs.org/"
  exit 1
fi

if ! aws sts get-caller-identity &> /dev/null; then
  echo "✗ AWS credentials not configured. Run 'aws configure'"
  exit 1
fi
echo "✓ Prerequisites met"
echo ""

# Step 2: Install dependencies
echo "Installing dependencies..."
npm install
cd lambda && npm install && cd ..
echo "✓ Dependencies installed"
echo ""

# Step 3: Initialize Pulumi stack
echo "Initializing Pulumi stack..."
if ! pulumi stack ls | grep -q "^dev"; then
  pulumi stack init dev
else
  pulumi stack select dev
fi
pulumi config set aws:region ap-south-1
echo "✓ Stack initialized: dev"
echo ""

# Step 4: Show preview
echo "=========================================="
echo "Infrastructure Preview"
echo "=========================================="
echo "This will create:"
echo "  • 1 VPC (10.0.0.0/16)"
echo "  • 6 Subnets (3 public, 3 private)"
echo "  • Internet Gateway + NAT Gateway"
echo "  • 4 Security Groups"
echo "  • RDS PostgreSQL (db.t3.micro)"
echo "  • EC2 Instance (t3.micro) with Docker"
echo "  • Lambda Function"
echo "  • API Gateway (HTTP)"
echo "=========================================="
echo ""

read -p "Proceed with deployment? (y/n) " -n 1 -r
echo ""
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
  echo "Deployment cancelled"
  exit 1
fi

# Step 5: Deploy
echo ""
echo "Deploying infrastructure..."
pulumi up --skip-preview --yes

echo ""
echo "=========================================="
echo "✓ Deployment Complete!"
echo "=========================================="
echo ""

# Step 6: Show outputs
echo "Retrieving outputs..."
API_ENDPOINT=$(pulumi stack output apiEndpoint)
EC2_IP=$(pulumi stack output ec2PublicIp)
RDS_ENDPOINT=$(pulumi stack output rdsEndpoint)
LAMBDA_NAME=$(pulumi stack output lambdaFunctionName)

echo ""
echo "=========================================="
echo "Infrastructure Endpoints"
echo "=========================================="
echo "API Gateway:     $API_ENDPOINT"
echo "EC2 Public IP:   $EC2_IP"
echo "RDS Endpoint:    $RDS_ENDPOINT"
echo "Lambda Function: $LAMBDA_NAME"
echo "=========================================="
echo ""

# Step 7: Wait for EC2 to boot
echo "Waiting for EC2 to boot and Docker to start..."
echo "(This typically takes 2-3 minutes)"
echo ""

for i in {1..30}; do
  if curl -s "http://$EC2_IP" > /dev/null 2>&1; then
    echo "✓ EC2 is ready!"
    break
  fi
  echo "  Attempt $i/30 - Waiting for EC2..."
  sleep 6
done

echo ""

# Step 8: Test endpoints
echo "=========================================="
echo "Testing Endpoints"
echo "=========================================="

echo ""
echo "Testing EC2 endpoint (GET /ec2)..."
curl -s "$API_ENDPOINT/ec2" | head -c 200
echo ""

echo ""
echo "Testing Lambda endpoint (GET /lambda)..."
echo "This will check RDS, EC2, and google.com reachability..."
LAMBDA_RESPONSE=$(curl -s "$API_ENDPOINT/lambda")
echo "$LAMBDA_RESPONSE" | jq '.'

echo ""
echo "=========================================="
echo "Deployment Successful!"
echo "=========================================="
echo ""
echo "Next steps:"
echo "  1. Check full Lambda response:"
echo "     curl $API_ENDPOINT/lambda | jq ."
echo ""
echo "  2. SSH to EC2 and check Docker:"
echo "     ssh -i ~/.ssh/your-key.pem ec2-user@$EC2_IP"
echo "     sudo docker ps"
echo ""
echo "  3. Clean up when done:"
echo "     pulumi destroy"
echo ""
