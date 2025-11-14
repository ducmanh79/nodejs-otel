const express = require('express');
const winston = require('winston');
const expressWinston = require('express-winston');
const { trace, context } = require('@opentelemetry/api');

const app = express();
const PORT = process.env.PORT || 3000;

const logsAPI = require('@opentelemetry/api-logs');
const otelLogger = logsAPI.logs.getLogger('nodejs-app');

otelLogger.emit({
  body: 'Health check called',
  severityNumber: 9,
  severityText: 'INFO',
  attributes: { endpoint: '/health' }
});

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: {
    service: 'nodejs-app',
    environment: process.env.DEPLOYMENT_ENVIRONMENT || 'production'
  },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

app.use(expressWinston.logger({
  transports: [
    new winston.transports.Console()
  ],
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  meta: true,
  msg: "HTTP {{req.method}} {{req.url}}",
  expressFormat: true,
  colorize: false,
  dynamicMeta: (req, res) => {
    const span = trace.getSpan(context.active());
    if (span) {
      const spanContext = span.spanContext();
      return {
        trace_id: spanContext.traceId,
        span_id: spanContext.spanId,
        trace_flags: spanContext.traceFlags
      };
    }
    return {};
  }
}));

app.get('/health', (req, res) => {
  logger.info('Health check called');
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

app.get('/date', (req, res) => {
  const tracer = trace.getTracer('nodejs-app');
  const span = tracer.startSpan('generate-date');

  try {
    const isoDate = new Date().toISOString();

    span.setAttribute('date.format', 'ISO8601');
    span.setAttribute('http.response.size', isoDate.length);

    logger.info('Date endpoint called', {
      method: req.method,
      path: req.path,
      userAgent: req.get('user-agent'),
      responseDate: isoDate
    });

    res.type('text/plain');
    res.send(isoDate);

    span.setStatus({ code: 1 }); 
  } catch (error) {
    logger.error('Error generating date', {
      error: error.message,
      stack: error.stack
    });

    span.setStatus({ code: 2, message: error.message }); 
    span.recordException(error);

    res.status(500).send('Internal Server Error');
  } finally {
    span.end();
  }
});

// Error logging middleware
app.use(expressWinston.errorLogger({
  transports: [
    new winston.transports.Console()
  ],
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  )
}));

app.listen(PORT, () => {
  logger.info(`Server is running on port ${PORT}`, {
    port: PORT,
    nodeVersion: process.version,
    platform: process.platform
  });
});
