# K6 Load Testing Guide

This guide shows how to use K6 to perform load testing on your Node.js application and observe HPA and Karpenter in action.

## Overview

The K6 load test gradually increases load on your application:
- **Ramp-up**: 0 → 50 → 100 → 200 → 300 users (15 minutes)
- **Sustained load**: 300 users for 10 minutes
- **Peak load**: 500 users for 5 minutes
- **Ramp-down**: 500 → 0 users (2 minutes)

**Total duration**: ~35 minutes

## Files Created

1. **k6-load-test.js** - K6 test script (for local testing)
2. **k8s/k6-configmap.yaml** - ConfigMap containing the test script
3. **k8s/k6-job.yaml** - Kubernetes Job for one-time test execution
4. **k8s/k6-cronjob.yaml** - CronJob for scheduled testing

## Prerequisites

- Kubernetes cluster with:
  - nodejs-app deployed
  - HPA configured
  - Karpenter installed (optional but recommended)
- kubectl access

## Option 1: Run K6 Locally

### Install K6

**macOS:**
```bash
brew install k6
```

**Linux:**
```bash
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update
sudo apt-get install k6
```

**Windows:**
```bash
choco install k6
```

### Run the test

```bash
# Test against service (requires port-forward)
kubectl port-forward service/nodejs-app-service 3000:80

# In another terminal, run K6
k6 run k6-load-test.js -e BASE_URL=http://localhost:3000

# Or test against ingress (if configured)
k6 run k6-load-test.js -e USE_INGRESS=true -e INGRESS_URL=http://your-domain.com
```

## Option 2: Run K6 in Kubernetes (Recommended)

### Step 1: Deploy the ConfigMap

```bash
kubectl apply -f k8s/k6-configmap.yaml
```

Verify:
```bash
kubectl get configmap k6-test-script
```

### Step 2: Run the Load Test Job

```bash
kubectl apply -f k8s/k6-job.yaml
```

### Step 3: Monitor the Test

```bash
# Watch the K6 job
kubectl get jobs k6-load-test -w

# Watch K6 logs in real-time
kubectl logs -f job/k6-load-test

# In another terminal, watch pods scaling
kubectl get pods -l app=nodejs-app -w

# Watch HPA
kubectl get hpa nodejs-app-hpa -w

# Watch nodes (Karpenter provisioning)
kubectl get nodes -w
```

### Step 4: Watch Autoscaling in Action

Open multiple terminal windows to monitor:

**Terminal 1 - HPA Status:**
```bash
watch kubectl get hpa nodejs-app-hpa
```

**Terminal 2 - Pod Count:**
```bash
watch kubectl get pods -l app=nodejs-app -o wide
```

**Terminal 3 - Node Status:**
```bash
watch kubectl get nodes -l workload-type=nodejs -o wide
```

**Terminal 4 - K6 Output:**
```bash
kubectl logs -f job/k6-load-test
```

**Terminal 5 - Karpenter Logs:**
```bash
kubectl logs -f -n karpenter -l app.kubernetes.io/name=karpenter
```

## Expected Behavior

### Phase 1: Ramp-up (0-15 minutes)
- CPU/Memory usage increases
- HPA starts scaling pods from 3 → up to 10 replicas
- Karpenter may provision additional nodes if needed

### Phase 2: Sustained Load (15-25 minutes)
- Pods stabilize at scaled count
- Metrics should stay within thresholds
- Response times should remain < 500ms

### Phase 3: Peak Load (25-33 minutes)
- Maximum scaling occurs
- HPA reaches max replicas (10)
- Karpenter provisions more nodes if capacity is needed
- This tests the limits of your setup

### Phase 4: Ramp-down (33-35 minutes)
- Load decreases
- HPA gradually scales down pods
- Karpenter will eventually deprovision unused nodes (after consolidation delay)

## Verification Commands

### Check K6 Job Status

```bash
# Get job status
kubectl get job k6-load-test

# Get job details
kubectl describe job k6-load-test

# Get full logs
kubectl logs job/k6-load-test
```

### Check HPA Scaling

```bash
# Current HPA status
kubectl get hpa nodejs-app-hpa

# HPA events
kubectl describe hpa nodejs-app-hpa

# Pod replica count over time
kubectl get deployment nodejs-app
```

### Check Karpenter Provisioning

```bash
# Nodes created by Karpenter
kubectl get nodes -l workload-type=nodejs

# NodeClaims
kubectl get nodeclaims

# Karpenter events
kubectl get events -n karpenter --sort-by='.lastTimestamp'
```

### Check Application Metrics

```bash
# CPU usage per pod
kubectl top pods -l app=nodejs-app

# Memory usage per pod
kubectl top pods -l app=nodejs-app

# Node resource usage
kubectl top nodes
```

## Analyzing Results

### K6 Metrics to Look For

At the end of the test, K6 will output:
- **http_req_duration**: Response times (p95 should be < 500ms)
- **http_req_failed**: Failed requests (should be < 5%)
- **errors**: Custom error rate (should be < 1%)
- **iterations**: Total requests completed
- **vus**: Virtual users (should match your load profile)

### Example Output:
```
✓ status is 200
✓ response time < 500ms
✓ response has content
✓ content is ISO date

checks.........................: 100.00% ✓ 45678 ✗ 0
data_received..................: 2.1 MB  60 kB/s
data_sent......................: 4.5 MB  130 kB/s
http_req_duration..............: avg=45ms   min=12ms med=38ms max=456ms p(95)=98ms p(99)=234ms
http_req_failed................: 0.00%   ✓ 0     ✗ 45678
iterations.....................: 45678   1302/s
```

## Option 3: Scheduled Load Tests (CronJob)

### Deploy the CronJob

```bash
kubectl apply -f k8s/k6-cronjob.yaml
```

This will run the load test daily at 2 AM.

### Manage the CronJob

```bash
# View CronJob
kubectl get cronjob k6-scheduled-load-test

# View job history
kubectl get jobs -l app=k6-load-test

# Manually trigger a test
kubectl create job --from=cronjob/k6-scheduled-load-test k6-manual-test

# Suspend scheduled tests
kubectl patch cronjob k6-scheduled-load-test -p '{"spec":{"suspend":true}}'

# Resume scheduled tests
kubectl patch cronjob k6-scheduled-load-test -p '{"spec":{"suspend":false}}'
```

## Customizing the Load Test

### Modify Test Parameters

Edit [k8s/k6-configmap.yaml](k8s/k6-configmap.yaml) and change the `stages`:

```javascript
export const options = {
  stages: [
    { duration: '1m', target: 100 },   // Quick ramp to 100 users
    { duration: '5m', target: 100 },   // Hold at 100
    { duration: '1m', target: 0 },     // Ramp down
  ],
};
```

Then update the ConfigMap:
```bash
kubectl apply -f k8s/k6-configmap.yaml

# Delete and recreate the job to use new config
kubectl delete job k6-load-test
kubectl apply -f k8s/k6-job.yaml
```

### Test Different Endpoints

Modify the test script in the ConfigMap to test different endpoints:

```javascript
export default function () {
  const url = USE_INGRESS === 'true' ? INGRESS_URL : BASE_URL;

  // Test multiple endpoints
  http.get(`${url}/date`);
  http.get(`${url}/health`);  // Add more endpoints
}
```

## Troubleshooting

### K6 Job Fails Immediately

```bash
# Check job events
kubectl describe job k6-load-test

# Check pod logs
kubectl logs -l app=k6-load-test

# Common issues:
# - ConfigMap not found: kubectl get cm k6-test-script
# - Service DNS not resolving: Check service name and namespace
```

### No HPA Scaling Observed

```bash
# Check if HPA is configured
kubectl get hpa nodejs-app-hpa

# Check metrics server
kubectl get deployment metrics-server -n kube-system

# Check current metrics
kubectl get hpa nodejs-app-hpa -o yaml

# View HPA events
kubectl describe hpa nodejs-app-hpa
```

### Karpenter Not Provisioning Nodes

```bash
# Check if pods are pending
kubectl get pods -l app=nodejs-app

# Check Karpenter logs
kubectl logs -n karpenter -l app.kubernetes.io/name=karpenter

# Check NodePool
kubectl get nodepool nodejs-workload
kubectl describe nodepool nodejs-workload
```

### High Error Rates in K6

```bash
# Check pod logs for errors
kubectl logs -l app=nodejs-app

# Check if pods are ready
kubectl get pods -l app=nodejs-app

# Check service endpoints
kubectl get endpoints nodejs-app-service

# Check for resource throttling
kubectl top pods -l app=nodejs-app
```

## Advanced: Distributed Load Testing

For higher load, run multiple K6 instances:

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: k6-load-test-distributed
spec:
  parallelism: 5  # Run 5 K6 instances in parallel
  completions: 5
  template:
    # ... same as k6-job.yaml
```

Each instance will run independently, multiplying the total load.

## Cleanup

```bash
# Delete the job
kubectl delete job k6-load-test

# Delete the CronJob
kubectl delete cronjob k6-scheduled-load-test

# Delete the ConfigMap
kubectl delete configmap k6-test-script

# Wait for HPA to scale down
kubectl get hpa nodejs-app-hpa -w

# Wait for Karpenter to deprovision nodes
kubectl get nodes -w
```

## Integration with CI/CD

### GitHub Actions Example

```yaml
- name: Run K6 Load Test
  run: |
    kubectl apply -f k8s/k6-configmap.yaml
    kubectl apply -f k8s/k6-job.yaml
    kubectl wait --for=condition=complete --timeout=40m job/k6-load-test
    kubectl logs job/k6-load-test
```

## Monitoring with Prometheus/Grafana

K6 can export metrics to Prometheus. Update the job to use the Prometheus remote write:

```bash
k6 run --out experimental-prometheus-rw k6-load-test.js
```

Configure the environment in k6-job.yaml to point to your Prometheus endpoint.

## Best Practices

1. **Start Small**: Begin with lower VU counts to establish baseline
2. **Monitor Resources**: Watch CPU, memory, and network metrics
3. **Set Realistic Thresholds**: Adjust based on your application's SLA
4. **Test Different Scenarios**: Vary load patterns (spike, soak, stress)
5. **Run Regularly**: Schedule tests to catch performance regressions
6. **Review Results**: Analyze metrics and optimize bottlenecks

## Summary

The K6 load test will help you:
- ✅ Verify HPA is working correctly
- ✅ Confirm Karpenter provisions nodes as needed
- ✅ Identify performance bottlenecks
- ✅ Validate your scaling configuration
- ✅ Ensure application handles load gracefully
