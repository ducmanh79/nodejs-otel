import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const errorRate = new Rate('errors');

export const options = {
  stages: [
    { duration: '30s', target: 100 },   
    { duration: '1m', target: 200 },    
    { duration: '1m', target: 400 },    
    { duration: '1m', target: 600 },    

    { duration: '5m', target: 600 },    

    { duration: '1m', target: 1000 },   
    { duration: '3m', target: 1000 },  

    { duration: '2m', target: 0 },      
  ],

  thresholds: {
    http_req_duration: ['p(95)<1000'],
    errors: ['rate<0.05'],
    http_req_failed: ['rate<0.10'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://nodejs-app-service';
const USE_INGRESS = __ENV.USE_INGRESS || 'false';
const INGRESS_URL = __ENV.INGRESS_URL || 'http://nodejs-app.local';

export default function () {
  const url = USE_INGRESS === 'true' ? INGRESS_URL : BASE_URL;

  const response = http.get(`${url}/date`);

  const result = check(response, {
    'status is 200': (r) => r.status === 200,
    'response time < 500ms': (r) => r.timings.duration < 500,
    'response has content': (r) => r.body.length > 0,
    'content is ISO date': (r) => {
      try {
        const date = new Date(r.body);
        return !isNaN(date.getTime());
      } catch (e) {
        return false;
      }
    },
  });

  errorRate.add(!result);

  sleep(Math.random() * 0.09 + 0.01);
}

export function setup() {
  console.log(`Starting load test against: ${USE_INGRESS === 'true' ? INGRESS_URL : BASE_URL}`);
}

export function teardown(data) {
  console.log('Load test completed');
}
