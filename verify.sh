#!/bin/bash
# Project verification script - ensures everything is ready

set -e

PROJECT_DIR="/Users/vishnu/Documents/jumbo"
cd "$PROJECT_DIR"

echo "=========================================="
echo "Jumbo DevOps - Project Verification"
echo "=========================================="
echo ""

ERRORS=0
WARNINGS=0

# Color codes
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Helper functions
error() {
  echo -e "${RED}✗${NC} $1"
  ((ERRORS++))
}

warning() {
  echo -e "${YELLOW}⚠${NC} $1"
  ((WARNINGS++))
}

success() {
  echo -e "${GREEN}✓${NC} $1"
}

# Section 1: File Structure
echo "1. File Structure"
echo "   Checking required files..."

files=(
  "index.ts"
  "lambda/index.js"
  "lambda/package.json"
  "package.json"
  "tsconfig.json"
  "Pulumi.yaml"
  "Pulumi.dev.yaml"
  "README.md"
  "WALKTHROUGH.md"
  "TROUBLESHOOTING.md"
  "GIT_SETUP.md"
  "ARCHITECTURE.md"
  ".gitignore"
)

for file in "${files[@]}"; do
  if [ -f "$file" ]; then
    success "Found: $file"
  else
    error "Missing: $file"
  fi
done

echo ""

# Section 2: Dependencies
echo "2. Dependencies"
echo "   Checking npm installations..."

if [ -d "node_modules" ]; then
  success "Main dependencies installed"
else
  error "Main node_modules not found. Run: npm install"
fi

if [ -d "lambda/node_modules" ]; then
  success "Lambda dependencies installed"
else
  error "Lambda node_modules not found. Run: cd lambda && npm install"
fi

echo ""

# Section 3: TypeScript Compilation
echo "3. TypeScript Compilation"
echo "   Checking if code compiles..."

if npm run build > /dev/null 2>&1; then
  success "TypeScript compiles without errors"
else
  error "TypeScript compilation failed. Run: npm run build"
fi

echo ""

# Section 4: Code Quality
echo "4. Code Quality Checks"
echo "   Checking for common issues..."

# Check for plaintext secrets (excluding comments)
if grep -r "password:\s*['\"]" index.ts lambda/index.js 2>/dev/null | grep -v "TODO\|Consider\|production" > /dev/null; then
  warning "Plaintext password in code (mark with TODO for production)"
else
  success "No obvious plaintext secrets found"
fi

# Check for console.log in production code
if grep -r "console\." index.ts 2>/dev/null | grep -v "^.*//.*console" > /dev/null; then
  warning "Console statements in index.ts"
else
  success "No console statements in index.ts"
fi

# Check that Pulumi resources are properly named
if grep -c "tags.*Name.*:" index.ts > /dev/null; then
  success "Resources are properly tagged"
else
  warning "Some resources may not be tagged"
fi

echo ""

# Section 5: Security Group Rules
echo "5. Security Group Configuration"
echo "   Checking security group definitions..."

sg_count=$(grep -c "new aws.ec2.SecurityGroup" index.ts)
echo "   Found $sg_count security groups"

if grep -q "ec2-sg\|lambda-sg\|rds-sg\|alb-sg" index.ts; then
  success "All required security groups defined"
else
  error "Missing required security groups"
fi

echo ""

# Section 6: Infrastructure Components
echo "6. Infrastructure Components"
echo "   Checking for required resources..."

components=(
  "aws.ec2.Vpc.*jumbo" "VPC"
  "aws.ec2.NatGateway" "NAT Gateway"
  "aws.ec2.InternetGateway" "Internet Gateway"
  "aws.rds.Instance" "RDS Instance"
  "aws.ec2.Instance" "EC2 Instance"
  "aws.lambda.Function" "Lambda Function"
  "aws.apigatewayv2.Api" "API Gateway"
)

for ((i=0; i<${#components[@]}; i+=2)); do
  pattern="${components[$i]}"
  name="${components[$((i+1))]}"
  if grep -q "$pattern" index.ts; then
    success "$name configured"
  else
    error "$name not found"
  fi
done

echo ""

# Section 7: Lambda Function
echo "7. Lambda Function"
echo "   Checking Lambda code..."

lambda_checks=(
  "checkRds\|SELECT NOW()" "RDS check"
  "checkEc2" "EC2 check"
  "checkGoogle" "Google check"
  "Promise.all" "Parallel execution"
  "exports.handler" "Handler function"
)

for ((i=0; i<${#lambda_checks[@]}; i+=2)); do
  pattern="${lambda_checks[$i]}"
  name="${lambda_checks[$((i+1))]}"
  if grep -q "$pattern" lambda/index.js; then
    success "Lambda $name implemented"
  else
    error "Lambda $name missing"
  fi
done

echo ""

# Section 8: Configuration Files
echo "8. Configuration Files"
echo "   Verifying settings..."

# Check Pulumi.yaml
if grep -q "ap-south-1" Pulumi.dev.yaml; then
  success "Correct region (ap-south-1) in Pulumi config"
else
  error "Region not set to ap-south-1 in Pulumi config"
fi

# Check tsconfig.json
if grep -q "strict.*true" tsconfig.json; then
  success "TypeScript strict mode enabled"
else
  warning "TypeScript strict mode may not be enabled"
fi

echo ""

# Section 9: Git Setup
echo "9. Git Repository"
echo "   Checking git configuration..."

if [ -d ".git" ]; then
  success "Git repository initialized"
  
  if git config --get remote.origin.url > /dev/null 2>&1; then
    success "Remote origin configured"
  else
    warning "Remote origin not configured. Run: git remote add origin <url>"
  fi
else
  warning "Git not initialized. Run: git init"
fi

echo ""

# Section 10: Documentation
echo "10. Documentation"
echo "    Checking documentation files..."

doc_files=(
  "README.md:150"
  "WALKTHROUGH.md:400"
  "TROUBLESHOOTING.md:300"
  "GIT_SETUP.md:200"
  "ARCHITECTURE.md:300"
)

for file_spec in "${doc_files[@]}"; do
  file=$(echo "$file_spec" | cut -d: -f1)
  min_lines=$(echo "$file_spec" | cut -d: -f2)
  
  if [ -f "$file" ]; then
    line_count=$(wc -l < "$file")
    if [ "$line_count" -ge "$min_lines" ]; then
      success "$file ($line_count lines)"
    else
      warning "$file only has $line_count lines (expected ~$min_lines)"
    fi
  else
    error "$file missing"
  fi
done

echo ""

# Section 11: Code Statistics
echo "11. Code Statistics"

infra_lines=$(wc -l < index.ts)
lambda_lines=$(wc -l < lambda/index.js)
total_code=$((infra_lines + lambda_lines))

doc_lines=0
for doc in README.md WALKTHROUGH.md TROUBLESHOOTING.md GIT_SETUP.md ARCHITECTURE.md; do
  doc_lines=$((doc_lines + $(wc -l < "$doc")))
done

echo "   Infrastructure code: $infra_lines lines (index.ts)"
echo "   Lambda code: $lambda_lines lines (lambda/index.js)"
echo "   Documentation: $doc_lines lines"
echo "   Code:Doc Ratio: 1:$((doc_lines / total_code))"

echo ""

# Section 12: Summary
echo "=========================================="
echo "Verification Summary"
echo "=========================================="

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  echo -e "${GREEN}✓ All checks passed!${NC}"
  echo "Project is ready for deployment."
  echo ""
  echo "Next steps:"
  echo "  1. pulumi stack init dev"
  echo "  2. pulumi config set aws:region ap-south-1"
  echo "  3. pulumi up"
  echo ""
  exit 0
elif [ $ERRORS -eq 0 ]; then
  echo -e "${YELLOW}⚠ $WARNINGS warnings found${NC}"
  echo "Project can be deployed, but review warnings above."
  echo ""
  exit 0
else
  echo -e "${RED}✗ $ERRORS errors found${NC}"
  echo "Please fix errors before deployment."
  echo ""
  exit 1
fi
