const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const os = require('os');

const MAX_PRINT_BYTES = 5 * 1024 * 1024; // 5 MB safety limit
const USB_PRINT_TIMEOUT_MS = 20000;
const NETWORK_PRINT_TIMEOUT_MS = 6000;

// Serialize print jobs so concurrent requests from multiple mobile phones don't collide
let usbPrintQueue = Promise.resolve();
const networkPrintQueues = new Map();

const enqueueUsbJob = (fn) => {
  const run = usbPrintQueue.then(fn, fn);
  usbPrintQueue = run.catch(() => {});
  return run;
};

const enqueueNetworkJob = (key, fn) => {
  const prev = networkPrintQueues.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  networkPrintQueues.set(key, run.catch(() => {}).finally(() => {
    if (networkPrintQueues.get(key) === run) {
      networkPrintQueues.delete(key);
    }
  }));
  return run;
};

const decodePrintBuffer = (contentBytesBase64) => {
  if (typeof contentBytesBase64 !== 'string' || !contentBytesBase64.trim()) {
    throw new Error('Print payload (base64Bytes) is required.');
  }
  const buffer = Buffer.from(contentBytesBase64, 'base64');
  if (!buffer.length) {
    throw new Error('Print payload decoded to 0 bytes.');
  }
  if (buffer.length > MAX_PRINT_BYTES) {
    throw new Error(`Print payload exceeds maximum size (${MAX_PRINT_BYTES} bytes).`);
  }
  return buffer;
};

/**
 * Allows private LAN / loopback IPv4 addresses and .local hostnames only
 */
const isValidLanPrinterHost = (host) => {
  if (typeof host !== 'string') return false;
  const trimmed = host.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed === 'localhost' || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$/.test(trimmed)) {
    return true;
  }
  const ipv4Match = trimmed.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) return false;
  const octets = ipv4Match.slice(1).map((n) => parseInt(n, 10));
  if (octets.some((o) => o < 0 || o > 255)) return false;
  const [a, b] = octets;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
};

const isTvsPrinterName = (name = '') => {
  const lower = String(name).toLowerCase();
  return lower.includes('tvse') || lower.includes('rp3200') || lower.includes('rp-3200') || lower.includes('rp 3200');
};

/**
 * Detects all installed Windows printers and the preferred default thermal printer
 */
const getInstalledPrinters = () => new Promise((resolve) => {
  if (process.platform !== 'win32') {
    return resolve({ printers: [], defaultPrinter: null });
  }

  const psArgs = [
    '-NoProfile',
    '-Command',
    'Get-Printer | Select-Object Name, PortName, DriverName, PrinterStatus, WorkOffline | ConvertTo-Json -Compress'
  ];

  execFile('powershell', psArgs, { timeout: 10000, windowsHide: true }, (err, stdout) => {
    if (err || !stdout || !stdout.trim()) {
      return resolve({ printers: [], defaultPrinter: null });
    }
    try {
      const parsed = JSON.parse(stdout.trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const printers = list
        .filter((p) => p && p.Name)
        .map((p) => ({
          name: String(p.Name),
          port: p.PortName ? String(p.PortName) : '',
          driver: p.DriverName ? String(p.DriverName) : '',
          status: p.PrinterStatus !== undefined ? String(p.PrinterStatus) : 'Unknown',
          offline: Boolean(p.WorkOffline),
          isTvs: isTvsPrinterName(p.Name) || isTvsPrinterName(p.DriverName)
        }));

      // Prefer TVS thermal printer, then any USB printer, then first printer
      const defaultPrinter =
        printers.find((p) => p.isTvs) ||
        printers.find((p) => p.port.toUpperCase().startsWith('USB')) ||
        printers[0] ||
        null;

      resolve({ printers, defaultPrinter });
    } catch {
      resolve({ printers: [], defaultPrinter: null });
    }
  });
});

/**
 * Sends raw ESC/POS bytes directly to a Windows printer via Winspool.drv (serialized queue)
 */
const printRawToWindowsPrinter = (printerName, contentBytesBase64) => {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Direct Windows USB printing is only supported on a Windows host PC.'));
  }
  const cleanPrinterName = String(printerName || '').trim();
  if (!cleanPrinterName) {
    return Promise.reject(new Error('Printer name is required.'));
  }

  let buffer;
  try {
    buffer = decodePrintBuffer(contentBytesBase64);
  } catch (err) {
    return Promise.reject(err);
  }

  return enqueueUsbJob(() => new Promise((resolve, reject) => {
    const jobId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const tempFile = path.join(os.tmpdir(), `tvs_receipt_${jobId}.bin`);
    const psFile = path.join(os.tmpdir(), `run_print_${jobId}.ps1`);

    const cleanup = () => {
      try { fs.unlinkSync(tempFile); } catch {}
      try { fs.unlinkSync(psFile); } catch {}
    };

    try {
      fs.writeFileSync(tempFile, buffer);

      const psScript = `
$ErrorActionPreference = 'Stop'
$printerName = $env:POS_PRINTER_NAME
$receiptFile = $env:POS_RECEIPT_FILE

$code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
public class RawPrinterHelper {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
    public class DOCINFOA {
        [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
    }
    [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);
    [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    public static extern bool ClosePrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
    [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    public static extern bool EndDocPrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    public static extern bool StartPagePrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    public static extern bool EndPagePrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

    public static int SendFile(string szPrinterName, string szFileName) {
        byte[] bytes = File.ReadAllBytes(szFileName);
        IntPtr hPrinter = IntPtr.Zero;
        DOCINFOA di = new DOCINFOA();
        di.pDocName = "Thermal Receipt";
        di.pDataType = "RAW";
        if (!OpenPrinter(szPrinterName.Normalize(), out hPrinter, IntPtr.Zero)) {
            return Marshal.GetLastWin32Error();
        }
        try {
            if (!StartDocPrinter(hPrinter, 1, di)) {
                return Marshal.GetLastWin32Error();
            }
            try {
                if (!StartPagePrinter(hPrinter)) {
                    return Marshal.GetLastWin32Error();
                }
                IntPtr pBytes = Marshal.AllocCoTaskMem(bytes.Length);
                try {
                    Marshal.Copy(bytes, 0, pBytes, bytes.Length);
                    Int32 dwWritten = 0;
                    if (!WritePrinter(hPrinter, pBytes, bytes.Length, out dwWritten) || dwWritten != bytes.Length) {
                        int err = Marshal.GetLastWin32Error();
                        return err != 0 ? err : -1;
                    }
                    return 0;
                } finally {
                    Marshal.FreeCoTaskMem(pBytes);
                    EndPagePrinter(hPrinter);
                }
            } finally {
                EndDocPrinter(hPrinter);
            }
        } finally {
            ClosePrinter(hPrinter);
        }
    }
}
"@

if (-not ([System.Management.Automation.PSTypeName]'RawPrinterHelper').Type) {
    Add-Type -TypeDefinition $code
}
$codeErr = [RawPrinterHelper]::SendFile($printerName, $receiptFile)
if ($codeErr -eq 0) {
    Write-Output "PRINT_OK"
} else {
    Write-Error "PRINT_ERROR:Win32Error=$codeErr"
    exit 1
}
`;
      fs.writeFileSync(psFile, psScript, 'utf8');
    } catch (writeErr) {
      cleanup();
      return reject(new Error(`Failed preparing print job: ${writeErr.message}`));
    }

    execFile(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile],
      {
        timeout: USB_PRINT_TIMEOUT_MS,
        windowsHide: true,
        env: {
          ...process.env,
          POS_PRINTER_NAME: cleanPrinterName,
          POS_RECEIPT_FILE: tempFile
        }
      },
      (err, stdout, stderr) => {
        cleanup();
        const out = String(stdout || '');
        const errOut = String(stderr || '');
        if (err || !out.includes('PRINT_OK')) {
          const detail = (errOut || out || (err && err.message) || 'Unknown spooler error').trim();
          return reject(new Error(`Failed printing to "${cleanPrinterName}": ${detail}`));
        }
        resolve({ jobId, bytesSent: buffer.length, printerName: cleanPrinterName });
      }
    );
  }));
};

/**
 * Sends raw ESC/POS bytes directly to a LAN / Wi-Fi / Ethernet thermal printer over TCP (default port 9100)
 */
const printRawToNetworkPrinter = (host, port = 9100, contentBytesBase64, timeoutMs = NETWORK_PRINT_TIMEOUT_MS) => {
  const cleanHost = String(host || '').trim();
  const numericPort = parseInt(String(port || 9100), 10);

  if (!isValidLanPrinterHost(cleanHost)) {
    return Promise.reject(new Error('Invalid LAN printer IP/host. Use a local network IP (e.g. 192.168.1.200) or .local hostname.'));
  }
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
    return Promise.reject(new Error('Printer TCP port must be between 1 and 65535 (usually 9100).'));
  }

  let buffer;
  try {
    buffer = decodePrintBuffer(contentBytesBase64);
  } catch (err) {
    return Promise.reject(err);
  }

  const queueKey = `${cleanHost.toLowerCase()}:${numericPort}`;
  return enqueueNetworkJob(queueKey, () => new Promise((resolve, reject) => {
    const jobId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const socket = new net.Socket();
    let settled = false;

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      reject(new Error(`Failed printing to LAN printer ${cleanHost}:${numericPort}: ${err.message}`));
    };

    const finishSuccess = () => {
      if (settled) return;
      settled = true;
      resolve({ jobId, bytesSent: buffer.length, host: cleanHost, port: numericPort });
    };

    socket.setTimeout(timeoutMs);

    socket.once('timeout', () => {
      finishError(new Error(`Connection timed out after ${timeoutMs}ms. Check printer power, Wi-Fi/Ethernet cable, and IP address.`));
    });

    socket.once('error', (err) => {
      finishError(err);
    });

    socket.connect(numericPort, cleanHost, () => {
      socket.write(buffer, (writeErr) => {
        if (writeErr) return finishError(writeErr);
        socket.end(() => {
          finishSuccess();
        });
      });
    });
  }));
};

module.exports = {
  getInstalledPrinters,
  printRawToWindowsPrinter,
  printRawToNetworkPrinter,
  isValidLanPrinterHost
};
