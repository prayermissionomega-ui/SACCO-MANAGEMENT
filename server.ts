import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from './src/lib/firebase-admin.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (decoded.email_verified !== true) {
      res.status(403).json({ error: 'Forbidden: Verified email required' });
      return;
    }
    req.user = decoded;
    next();
  } catch (err) {
    console.error('Token verification failed:', err instanceof Error ? err.message : 'Invalid token');
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

// Replaceable Ugandan SMS Gateway Adapter Interface
interface SmsSendPayload {
  id: string;
  to: string;
  message: string;
  encoding: 'GSM-7' | 'Unicode';
  segmentCount: number;
  senderId?: string;
  weekAmountUgx?: number;
}

interface SmsSendOutcome {
  id: string;
  status: 'submitted' | 'accepted' | 'failed';
  providerMessageId?: string;
  providerCostUgx?: number;
  failureReason?: string;
}

interface SmsGatewayAdapter {
  name: string;
  checkBalance(): Promise<{
    liveSupported: boolean;
    configured: boolean;
    connected?: boolean;
    balanceCredits?: number;
    rawBalanceText?: string;
    message: string;
  }>;
  sendSingleSegment(item: SmsSendPayload): Promise<SmsSendOutcome>;
}

function isValidSingleSegmentServerCheck(message: string): { ok: boolean; reason?: string } {
  if (!message || message.trim().length === 0) {
    return { ok: false, reason: 'Message encoding or length problem: empty message' };
  }
  const gsmBasic =
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
  const gsmExt = '^{}\\[~]|€';
  let septets = 0;
  let unicode = false;
  for (const ch of message) {
    if (gsmBasic.includes(ch)) septets += 1;
    else if (gsmExt.includes(ch)) septets += 2;
    else {
      unicode = true;
      break;
    }
  }
  if (unicode) {
    if (message.length > 70) {
      return {
        ok: false,
        reason: `Message encoding or length problem: ${message.length}/70 Unicode characters exceeds 1 segment`,
      };
    }
    return { ok: true };
  }
  if (septets > 160) {
    return {
      ok: false,
      reason: `Message encoding or length problem: ${septets}/160 GSM-7 septets exceeds 1 segment`,
    };
  }
  return { ok: true };
}

class BulkSmsUgandaAdapter implements SmsGatewayAdapter {
  name = 'bulksms_uganda';

  private getConfig() {
    const rawKey = process.env.BULKSMS_UGANDA_API_KEY?.trim() || '';
    const apiKey = rawKey
      .replace(/^["']|["']$/g, '')
      .replace(/^Bearer\s+/i, '')
      .trim();
    const rawUrl = (
      process.env.BULKSMS_UGANDA_BASE_URL?.trim() || 'https://app.bulksmsug.com/api/v1'
    )
      .replace(/^["']|["']$/g, '')
      .replace(/\/+$/, '');
    const baseUrl = /\/api\/v\d+$/i.test(rawUrl) ? rawUrl : `${rawUrl}/api/v1`;
    return { apiKey, baseUrl };
  }

  private extractErrorText(json: Record<string, unknown>, rawText: string): string {
    if (typeof json.error === 'string' && json.error.trim()) return json.error.trim();
    if (typeof json.message === 'string' && json.message.trim()) return json.message.trim();
    if (typeof json.data === 'string' && json.data.trim()) return json.data.trim();
    if (rawText && !rawText.trim().startsWith('<')) return rawText.trim().slice(0, 180);
    return 'Request rejected by BulkSMS Uganda';
  }

  async checkBalance() {
    const { apiKey, baseUrl } = this.getConfig();
    if (!apiKey) {
      return {
        liveSupported: false,
        configured: false,
        connected: false,
        message:
          'BulkSMS Uganda API key is not set on the server yet. Add BULKSMS_UGANDA_API_KEY in application secrets.',
      };
    }
    try {
      // Lightweight zero-credit auth & connectivity probe (empty payload sends no SMS)
      const resp = await fetch(`${baseUrl}/send-sms`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'SACCO-Ledger-Pro/1.0',
        },
        body: '{}',
        signal: AbortSignal.timeout(10000),
      });
      const rawText = await resp.text();
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        // Non-JSON response
      }

      if (resp.status === 401 || resp.status === 403) {
        return {
          liveSupported: false,
          configured: true,
          connected: false,
          message: `BulkSMS Uganda rejected the API key (HTTP ${resp.status}): ${this.extractErrorText(json, rawText)}`,
        };
      }

      // HTTP 400 requesting phone number/message proves the API key authenticated successfully
      if (resp.status === 400 || resp.ok) {
        return {
          liveSupported: false,
          configured: true,
          connected: true,
          message:
            'Connected and authenticated with BulkSMS Uganda API. Your live account balance (including free test credits) is ready to send.',
        };
      }

      return {
        liveSupported: false,
        configured: true,
        connected: false,
        message: `BulkSMS Uganda returned HTTP ${resp.status}: ${this.extractErrorText(json, rawText)}`,
      };
    } catch (error) {
      return {
        liveSupported: false,
        configured: true,
        connected: false,
        message: `Unable to reach BulkSMS Uganda API: ${error instanceof Error ? error.message : 'Network error'}`,
      };
    }
  }

  private formatNumberForBulkSms(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.startsWith('0') && digits.length === 10) {
      return `256${digits.slice(1)}`;
    }
    if (digits.startsWith('7') && digits.length === 9) {
      return `256${digits}`;
    }
    return digits;
  }

  async sendSingleSegment(item: SmsSendPayload): Promise<SmsSendOutcome> {
    const { apiKey, baseUrl } = this.getConfig();
    const segCheck = isValidSingleSegmentServerCheck(item.message);
    if (!segCheck.ok) {
      return { id: item.id, status: 'failed', failureReason: segCheck.reason?.slice(0, 220) };
    }
    if (!/^\+?\d{9,15}$/.test(item.to.trim())) {
      return { id: item.id, status: 'failed', failureReason: 'Invalid telephone number' };
    }
    if (!apiKey) {
      return {
        id: item.id,
        status: 'failed',
        failureReason:
          'BULKSMS_UGANDA_API_KEY is not configured on the server.',
      };
    }

    const bulksmsNumber = this.formatNumberForBulkSms(item.to);

    try {
      const resp = await fetch(`${baseUrl}/send-sms`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'SACCO-Ledger-Pro/1.0',
        },
        body: JSON.stringify({
          number: bulksmsNumber,
          message: item.message,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const rawText = await resp.text();
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        // Non-JSON fallback handled below
      }

      const rawStatus = json.status;
      const explicitFailure = rawStatus === 0 || rawStatus === false || rawStatus === '0';
      const errMsg = this.extractErrorText(json, rawText);

      if (!resp.ok || explicitFailure) {
        const lower = errMsg.toLowerCase();
        const reason =
          resp.status === 401 || resp.status === 403 || lower.includes('invalid api key')
            ? `Provider rejection: ${errMsg}`
            : resp.status === 402 ||
              lower.includes('insufficient') ||
              lower.includes('credit') ||
              lower.includes('balance')
            ? `Insufficient SMS balance: ${errMsg}`
            : `Provider rejection: ${errMsg}`;
        return { id: item.id, status: 'failed', failureReason: reason.slice(0, 220) };
      }

      const dataObj =
        json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : null;
      const providerId =
        json.id || json.message_id || json.messageId || dataObj?.id || undefined;
      const providerStatus = String(
        rawStatus ?? dataObj?.status ?? ''
      )
        .trim()
        .toLowerCase();
      const isOkStatus =
        providerStatus === '' ||
        providerStatus === '1' ||
        providerStatus === 'true' ||
        ['sent', 'queued', 'accepted', 'delivered', 'success', 'pending', 'submitted'].includes(
          providerStatus
        );

      if (!json.error && isOkStatus) {
        const calcCredits = Number(json.calculatedCredits ?? dataObj?.calculatedCredits ?? 1);
        return {
          id: item.id,
          status: 'accepted',
          ...(providerId ? { providerMessageId: String(providerId) } : {}),
          providerCostUgx: Number.isFinite(calcCredits) && calcCredits > 0 ? calcCredits : 1,
        };
      }

      return {
        id: item.id,
        status: 'failed',
        failureReason: errMsg.slice(0, 220),
      };
    } catch (error) {
      return {
        id: item.id,
        status: 'failed',
        failureReason: `Network failure: ${error instanceof Error ? error.message : 'Unable to reach BulkSMS Uganda'}`.slice(
          0,
          220
        ),
      };
    }
  }

  async checkMessageStatus(providerMessageId: string): Promise<{
    providerMessageId: string;
    status: string;
    failureReason?: string;
  } | null> {
    const { apiKey, baseUrl } = this.getConfig();
    if (!apiKey || !providerMessageId) return null;
    try {
      const resp = await fetch(`${baseUrl}/status/${encodeURIComponent(providerMessageId)}`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
          'User-Agent': 'SACCO-Ledger-Pro/1.0',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) return null;
      const json = (await resp.json()) as Record<string, unknown>;
      if (json.status === 0 || json.status === undefined) return null;
      return {
        providerMessageId: String(json.id || providerMessageId),
        status: String(json.status),
        failureReason:
          typeof json.error === 'string'
            ? json.error.slice(0, 220)
            : typeof json.data === 'string'
            ? json.data.slice(0, 220)
            : undefined,
      };
    } catch {
      return null;
    }
  }
}

class ManualGatewayAdapter implements SmsGatewayAdapter {
  name = 'manual';
  async checkBalance() {
    return {
      liveSupported: false,
      configured: true,
      message: 'Manual balance mode active — balance is internally estimated/reconciled.',
    };
  }
  async sendSingleSegment(item: SmsSendPayload): Promise<SmsSendOutcome> {
    const segCheck = isValidSingleSegmentServerCheck(item.message);
    if (!segCheck.ok) {
      return { id: item.id, status: 'failed', failureReason: segCheck.reason };
    }
    if (!/^\+?\d{9,15}$/.test(item.to.trim())) {
      return { id: item.id, status: 'failed', failureReason: 'Invalid telephone number' };
    }
    return {
      id: item.id,
      status: 'failed',
      failureReason: 'Manual mode active: switch System Settings to BulkSMS Uganda to send live SMS.',
    };
  }
}

function getGatewayAdapter(name?: string): SmsGatewayAdapter {
  if (name === 'manual') return new ManualGatewayAdapter();
  return new BulkSmsUgandaAdapter();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sacco-ledger-pro' });
  });

  app.get('/api/sms/balance', requireAuth, async (req: AuthRequest, res) => {
    try {
      const gateway = typeof req.query.gateway === 'string' ? req.query.gateway : 'bulksms_uganda';
      const adapter = getGatewayAdapter(gateway);
      const balance = await adapter.checkBalance();
      res.json({ provider: adapter.name, ...balance });
    } catch (err) {
      console.error('SMS balance check error:', err);
      res.status(500).json({ error: 'Unable to check SMS provider balance' });
    }
  });

  app.post('/api/sms/send-batch', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { gateway, senderId, messages } = req.body as {
        gateway?: string;
        senderId?: string;
        messages?: SmsSendPayload[];
      };
      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'No messages provided in batch' });
        return;
      }
      if (messages.length > 500) {
        res.status(400).json({ error: 'Batch size exceeds 500 messages limit' });
        return;
      }

      const adapter = getGatewayAdapter(gateway);
      const outcomes: SmsSendOutcome[] = [];
      for (const msg of messages) {
        if (typeof msg.weekAmountUgx === 'number' && msg.weekAmountUgx <= 0) {
          outcomes.push({
            id: msg.id,
            status: 'failed',
            failureReason: 'Skipped: no amount paid or saved for this week',
          });
          continue;
        }
        if (msg.segmentCount > 1) {
          outcomes.push({
            id: msg.id,
            status: 'failed',
            failureReason: 'Message encoding or length problem: multi-segment SMS blocked',
          });
          continue;
        }
        const outcome = await adapter.sendSingleSegment({ ...msg, senderId });
        outcomes.push(outcome);
      }
      res.json({ provider: adapter.name, outcomes });
    } catch (err) {
      console.error('SMS batch send error:', err);
      res.status(500).json({ error: 'Failed to process SMS batch' });
    }
  });

  // BulkSMS Uganda has no push webhooks; delivery status is polled via GET /api/v1/status/{id}
  app.post('/api/sms/check-statuses', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { gateway, providerMessageIds } = req.body as {
        gateway?: string;
        providerMessageIds?: string[];
      };
      if (gateway !== 'bulksms_uganda' || !Array.isArray(providerMessageIds)) {
        res.json({ events: [] });
        return;
      }
      if (!process.env.BULKSMS_UGANDA_API_KEY?.trim()) {
        res.status(400).json({
          error: 'BulkSMS Uganda API key is not configured on the server (BULKSMS_UGANDA_API_KEY).',
        });
        return;
      }
      const adapter = new BulkSmsUgandaAdapter();
      const ids = providerMessageIds
        .filter((pid): pid is string => typeof pid === 'string' && pid.trim().length > 0)
        .map((pid) => pid.trim())
        .slice(0, 100);

      const events: Array<{ providerMessageId: string; status: string; failureReason?: string }> = [];
      for (let i = 0; i < ids.length; i += 10) {
        const chunk = ids.slice(i, i + 10);
        const results = await Promise.all(chunk.map((pid) => adapter.checkMessageStatus(pid)));
        for (const st of results) {
          if (st) events.push(st);
        }
      }
      res.json({ events });
    } catch (err) {
      console.error('Status check error:', err);
      res.status(500).json({ error: 'Unable to check BulkSMS Uganda delivery statuses' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const mountDistServer = () => {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('boot-guard.js')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found' });
        return;
      }
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|woff2?|ttf|json|webmanifest)$/i.test(req.path)
      ) {
        res.status(404).type('text/plain').send('Not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  };

  if (process.env.NODE_ENV === 'production') {
    mountDistServer();
  } else {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      if (fs.existsSync(path.join(distDir, 'index.html'))) {
        mountDistServer();
      } else {
        throw new Error('Vite is unavailable and dist/index.html has not been built. Run npm run build first.');
      }
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`SACCO Ledger Pro server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failure:', err);
  process.exit(1);
});
