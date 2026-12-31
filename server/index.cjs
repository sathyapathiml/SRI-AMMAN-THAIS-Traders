const express = require('express');
const cors = require('cors');
const os = require('os');
const path = require('path');
const db = require('./db.cjs');
const { syncItemToPriceList } = require('./priceListSync.cjs');

const app = express();
const PORT = process.env.PORT || 5000;

// Allow Private Network Access preflight when accessed from local browser contexts
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const VIRTUAL_ADAPTER_RE = /wsl|vethernet|hyper-v|virtualbox|vbox|vmware|docker|br-|virbr|loopback|tailscale|zerotier|tun|tap/i;
const PREFERRED_ADAPTER_RE = /wi-fi|wifi|wlan|ethernet|^en\d|^eth\d/i;

const getLocalLanIps = () => {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        let score = 0;
        if (VIRTUAL_ADAPTER_RE.test(name)) score -= 100;
        if (PREFERRED_ADAPTER_RE.test(name)) score += 20;
        if (net.address.startsWith('192.168.')) score += 10;
        else if (net.address.startsWith('10.')) score += 6;
        else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(net.address)) score += 4;
        candidates.push({ name, address: net.address, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.map((c) => c.address);
};

const lanIps = getLocalLanIps();
const lanIp = lanIps[0] || 'localhost';

const printerService = require('./printerService.cjs');

// API Health Check Endpoint
app.get('/api/health', async (req, res) => {
  const currentLanIps = getLocalLanIps();
  const primaryLanIp = currentLanIps[0] || lanIp;
  res.json({
    status: 'ok',
    lanIp: primaryLanIp,
    lanIps: currentLanIps,
    port: PORT,
    platform: process.platform,
    timestamp: new Date().toISOString()
  });
});

// Windows Printer Detection, Direct USB Print & LAN Network Printer Relay (TCP 9100)
app.get('/api/printers', async (req, res) => {
  try {
    const data = await printerService.getInstalledPrinters();
    const currentLanIps = getLocalLanIps();
    res.json({
      ...data,
      lanIp: currentLanIps[0] || lanIp,
      lanIps: currentLanIps,
      port: PORT,
      platform: process.platform
    });
  } catch (err) {
    res.status(500).json({ error: err.message, printers: [], defaultPrinter: null });
  }
});

const isCloudHost = Boolean(
  process.env.RENDER ||
  process.env.RAILWAY_ENVIRONMENT ||
  process.env.FLY_APP_NAME ||
  process.env.DYNO
);

app.post('/api/print/usb', async (req, res) => {
  try {
    if (process.platform !== 'win32') {
      return res.status(400).json({
        success: false,
        error: 'Direct Windows USB printing must run on the billing PC server (not the cloud server). Open http://<Billing-PC-LAN-IP>:5000 on your phone over the same Wi-Fi.'
      });
    }
    const { printerName, base64Bytes } = req.body || {};
    if (!base64Bytes) {
      return res.status(400).json({ error: 'base64Bytes required' });
    }
    let targetPrinter = String(printerName || '').trim();
    if (!targetPrinter) {
      const detected = await printerService.getInstalledPrinters();
      targetPrinter = detected.defaultPrinter?.name || 'TVSE RP3200 Lite';
    }
    const result = await printerService.printRawToWindowsPrinter(targetPrinter, base64Bytes);
    res.json({
      success: true,
      jobId: result.jobId,
      bytesSent: result.bytesSent,
      printerName: result.printerName,
      message: `Receipt sent to ${result.printerName}`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const DEFAULT_NETWORK_PRINTER_HOST = process.env.LAN_PRINTER_HOST || '192.168.1.200';
const DEFAULT_NETWORK_PRINTER_PORT = parseInt(process.env.LAN_PRINTER_PORT || '9100', 10);

app.post('/api/print/network', async (req, res) => {
  try {
    const { host, port, base64Bytes } = req.body || {};
    const targetHost = String(host || DEFAULT_NETWORK_PRINTER_HOST).trim();
    const targetPort = port ? parseInt(port, 10) : DEFAULT_NETWORK_PRINTER_PORT;
    if (!base64Bytes) {
      return res.status(400).json({ success: false, error: 'base64Bytes required' });
    }
    if (isCloudHost && printerService.isValidLanPrinterHost(targetHost)) {
      return res.status(400).json({
        success: false,
        error: `This cloud server cannot reach private LAN printer ${targetHost}. Open http://<Billing-PC-LAN-IP>:5000 on your phone over the same Wi-Fi to print over LAN.`
      });
    }
    const result = await printerService.printRawToNetworkPrinter(targetHost, targetPort, base64Bytes);
    res.json({
      success: true,
      jobId: result.jobId,
      bytesSent: result.bytesSent,
      host: result.host,
      port: result.port,
      message: `Receipt sent to LAN printer ${result.host}:${result.port}`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API Routes
app.get('/api/inventory', async (req, res) => {
  try {
    const items = await db.getInventory();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/inventory', async (req, res) => {
  try {
    await db.saveInventoryItem(req.body);
    syncItemToPriceList(req.body);
    const items = await db.getInventory();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/inventory/:id', async (req, res) => {
  try {
    await db.deleteInventoryItem(req.params.id);
    const items = await db.getInventory();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/inventory/reset', async (req, res) => {
  try {
    await db.resetInventory();
    const items = await db.getInventory();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/inventory/import', async (req, res) => {
  try {
    await db.importInventory(req.body);
    const items = await db.getInventory();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/invoices', async (req, res) => {
  try {
    const invoices = await db.getInvoices();
    res.json(invoices);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/invoices/reset', async (req, res) => {
  try {
    await db.resetInvoices();
    const invoices = await db.getInvoices();
    res.json({ success: true, invoices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/invoices', async (req, res) => {
  try {
    const newInvoice = await db.saveInvoice(req.body);
    const invoices = await db.getInvoices();
    const inventory = await db.getInventory();
    res.json({ invoice: newInvoice, invoices, inventory });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/held-bills', async (req, res) => {
  try {
    const bills = await db.getHeldBills();
    res.json(bills);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/held-bills', async (req, res) => {
  try {
    await db.saveHeldBill(req.body);
    const bills = await db.getHeldBills();
    res.json(bills);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/held-bills/:id', async (req, res) => {
  try {
    await db.deleteHeldBill(req.params.id);
    const bills = await db.getHeldBills();
    res.json(bills);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/expenses', async (req, res) => {
  try {
    const expenses = await db.getExpenses();
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/expenses', async (req, res) => {
  try {
    await db.saveExpense(req.body);
    const expenses = await db.getExpenses();
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/expenses/:id', async (req, res) => {
  try {
    await db.deleteExpense(req.params.id);
    const expenses = await db.getExpenses();
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/settings', async (req, res) => {
  try {
    const settings = await db.getSettings();
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings', async (req, res) => {
  try {
    await db.saveSettings(req.body);
    const settings = await db.getSettings();
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// User Authentication Endpoints
const ADMIN_EMAIL = 'sathyapathi555@gmail.com';

app.post('/api/auth/login', async (req, res) => {
  try {
    const { identifier, password } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Username/Email and Password are required.' });
    }

    let user = await db.findUserByEmail(identifier);
    if (!user) {
      user = await db.findUserByUsername(identifier);
    }

    if (!user || user.password !== password) {
      return res.status(401).json({ error: 'Invalid username/email or password.' });
    }

    // Force sathyapathi555@gmail.com to be admin if email matches
    const role = user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? 'admin' : user.role;

    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role,
        createdAt: user.createdAt
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;
    if (!username || !email || !password) {
      return res.status(400).json({ error: 'Username, Email, and Password are required.' });
    }

    const existingEmail = await db.findUserByEmail(email);
    if (existingEmail) {
      return res.status(400).json({ error: 'An account with this email already exists.' });
    }

    const existingUser = await db.findUserByUsername(username);
    if (existingUser) {
      return res.status(400).json({ error: 'Username is already taken.' });
    }

    // Auto-assign admin role ONLY to sathyapathi555@gmail.com
    const role = email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase() ? 'admin' : 'worker';

    const newUser = {
      id: `user-${Date.now()}`,
      username: username.trim(),
      email: email.trim(),
      password,
      role,
      createdAt: new Date().toISOString()
    };

    await db.createUser(newUser);

    res.json({
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        role: newUser.role,
        createdAt: newUser.createdAt
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/users', async (req, res) => {
  try {
    const users = await db.getUsers();
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve Static Built Vite Frontend in Cloud Production Mode
const distPath = path.join(__dirname, '../dist');
app.use(express.static(distPath));

app.get('/', (req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

// Fallback for SPA routing in Express v5
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(path.join(distPath, 'index.html'));
  }
  next();
});

app.listen(PORT, '0.0.0.0', async () => {
  const currentLanIps = getLocalLanIps();
  const primaryIp = currentLanIps[0] || lanIp;
  const printerData = await printerService.getInstalledPrinters().catch(() => ({ defaultPrinter: null }));
  console.log(`\n======================================================`);
  console.log(`🚀 CLOUD / LAN BILLING SERVER ACTIVE!`);
  console.log(`📡 Local Host:      http://localhost:${PORT}`);
  console.log(`🌐 Network IP:      http://${primaryIp}:${PORT}`);
  console.log(`📱 Mobile Phone URL: http://${primaryIp}:${PORT} (same Wi-Fi)`);
  if (currentLanIps.length > 1) {
    console.log(`🔎 Other IPs:       ${currentLanIps.slice(1).map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  }
  if (printerData.defaultPrinter) {
    console.log(`🖨️  Default Printer: ${printerData.defaultPrinter.name} (${printerData.defaultPrinter.port || 'LAN'})`);
  } else {
    console.log(`🖨️  Default Printer: None detected (use LAN TCP 9100 or connect USB)`);
  }
  console.log(`======================================================\n`);
});
