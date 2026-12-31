import React, { useState, useEffect } from 'react';
import type { StoreSettings, PrinterConfig, User, Invoice } from '../types/pos';
import {
  Settings as SettingsIcon,
  Printer,
  Store,
  Save,
  X,
  Cpu,
  CheckCircle,
  Zap,
  Wifi,
  Smartphone,
  Copy,
  RefreshCw,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { requestSerialPort, isWebSerialSupported, testSerialPrint } from '../services/serialPrinter';
import {
  printViaUsbApi,
  printViaNetworkApi,
  testLanServerConnection,
  type DetectedPrinter
} from '../services/api';
import { buildEscPosBuffer, bufferToBase64 } from '../services/escpos';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: StoreSettings;
  onSaveSettings: (settings: StoreSettings) => void;
  printerConfig: PrinterConfig;
  onSavePrinterConfig: (config: PrinterConfig) => void;
  currentUser?: User | null;
  detectedPrinter?: DetectedPrinter | null;
  installedPrinters?: DetectedPrinter[];
  lanConnected?: boolean;
  lanIp?: string;
  lanIps?: string[];
  lanPort?: number;
  onRefreshPrinters?: (serverUrl?: string) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  printerConfig,
  onSavePrinterConfig,
  currentUser,
  detectedPrinter,
  installedPrinters = [],
  lanConnected = false,
  lanIp = '',
  lanIps = [],
  lanPort = 5000,
  onRefreshPrinters
}) => {
  const [storeForm, setStoreForm] = useState<StoreSettings>(settings);
  const [printerForm, setPrinterForm] = useState<PrinterConfig>(printerConfig);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [activeTab, setActiveTab] = useState<'store' | 'printer'>('store');
  const [isTesting, setIsTesting] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStoreForm(settings);
      setPrinterForm({
        ...printerConfig,
        networkPrinterPort: printerConfig.networkPrinterPort || 9100
      });
      setStatusMsg(null);
      setCopiedUrl(false);
    }
  }, [isOpen, settings, printerConfig]);

  if (!isOpen) return null;

  const isAdmin = currentUser?.role === 'admin';
  const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const primaryLanIp = lanIp || (lanIps[0] ?? '');
  const mobileAccessUrl = primaryLanIp
    ? `http://${primaryLanIp}:${lanPort || 5000}`
    : (typeof window !== 'undefined' ? window.location.origin : '');

  const showStatus = (text: string, isError = false, timeout = 4000) => {
    setStatusMsg({ text, isError });
    if (timeout > 0) {
      setTimeout(() => setStatusMsg(null), timeout);
    }
  };

  const handleSaveAll = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAdmin) {
      onSaveSettings(storeForm);
    } else {
      // Workers can only update their local counter number
      onSaveSettings({
        ...settings,
        counterNo: storeForm.counterNo || 'Counter 1'
      });
    }
    onSavePrinterConfig({
      ...printerForm,
      lanServerUrl: (printerForm.lanServerUrl || '').trim(),
      networkPrinterHost: (printerForm.networkPrinterHost || '').trim(),
      networkPrinterPort: printerForm.networkPrinterPort || 9100
    });
    showStatus('Settings saved successfully!', false, 1000);
    setTimeout(() => {
      onClose();
    }, 800);
  };

  const handleCopyMobileUrl = async () => {
    if (!mobileAccessUrl) return;
    try {
      await navigator.clipboard.writeText(mobileAccessUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      showStatus(`Open on phone: ${mobileAccessUrl}`, false, 4000);
    }
  };

  const handleTestLanConnection = async () => {
    setIsTesting(true);
    try {
      const res = await testLanServerConnection(printerForm.lanServerUrl);
      if (res.ok) {
        if (onRefreshPrinters) {
          await onRefreshPrinters(printerForm.lanServerUrl);
        }
        const printerInfo = res.defaultPrinter
          ? `Printer ready: ${res.defaultPrinter.name} (${res.defaultPrinter.port || 'USB'})`
          : 'Server connected (no Windows USB printer detected; you can use LAN IP:9100 mode).';
        showStatus(`Connected to ${res.serverUrl}. ${printerInfo}`, false, 5000);
      } else {
        showStatus(`Cannot reach LAN server: ${res.error}`, true, 6000);
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleConnectPort = async () => {
    try {
      const port = await requestSerialPort(printerForm.baudRate);
      if (port) {
        setPrinterForm((prev) => ({
          ...prev,
          printMode: 'serial',
          connectedPortName: 'COM / USB Serial Thermal Printer'
        }));
        showStatus('Successfully connected to Web Serial thermal printer port!');
      }
    } catch (err: any) {
      alert(`Serial Port Connection Error: ${err.message}`);
    }
  };

  const buildTestReceiptBase64 = (label: string): string => {
    const dummyInvoice: Invoice = {
      id: 'test-01',
      invoiceNo: 'TEST-00001',
      createdAt: new Date().toISOString(),
      customerName: label,
      items: [
        {
          id: 't-1',
          itemCode: 'TEST01',
          itemName: '80mm LAN Thermal Test Item',
          mrp: 100,
          qty: 1,
          stockQty: 50,
          discountValue: 0,
          discountType: 'percent',
          lineSubtotalMRP: 100,
          lineDiscountAmount: 0,
          lineTaxableAmount: 100,
          gstRate: 0,
          isGstApplicable: false,
          lineGstAmount: 0,
          lineCgstAmount: 0,
          lineSgstAmount: 0,
          lineGrandTotal: 100
        }
      ],
      subtotalMRP: 100,
      itemDiscountsTotal: 0,
      totalDiscount: 0,
      taxableAmount: 100,
      totalCGST: 0,
      totalSGST: 0,
      totalGST: 0,
      grandTotal: 100,
      paymentMode: 'Cash'
    };

    const escPosBytes = buildEscPosBuffer(dummyInvoice, storeForm, printerForm.autoCut, printerForm.openCashDrawer);
    return bufferToBase64(escPosBytes);
  };

  const handleTestPrint = async () => {
    try {
      showStatus('Sending test print ESC/POS bytes...');
      await testSerialPrint(storeForm, printerForm);
      showStatus('Test print command sent successfully!');
    } catch (err: any) {
      alert(`Test Print Error: ${err.message}`);
    }
  };

  const handleUsbTestPrint = async () => {
    setIsTesting(true);
    try {
      const targetPrinter = printerForm.usbPrinterName || detectedPrinter?.name || 'TVSE RP3200 Lite';
      const base64 = buildTestReceiptBase64('LAN / USB THERMAL TEST');
      const result = await printViaUsbApi(targetPrinter, base64, printerForm.lanServerUrl);
      if (result.ok) {
        showStatus(result.message || `Test receipt sent to ${targetPrinter} over LAN!`);
      } else {
        showStatus(`Print failed: ${result.error || 'Ensure PC server & printer are online.'}`, true, 6000);
      }
    } catch (err: any) {
      showStatus('Print error: ' + err.message, true, 5000);
    } finally {
      setIsTesting(false);
    }
  };

  const handleNetworkTestPrint = async () => {
    const host = (printerForm.networkPrinterHost || '').trim();
    const port = printerForm.networkPrinterPort || 9100;
    if (!host) {
      showStatus('Enter the LAN printer IP address first (e.g. 192.168.1.200).', true, 4000);
      return;
    }
    setIsTesting(true);
    try {
      const base64 = buildTestReceiptBase64(`LAN IP ${host}:${port}`);
      const result = await printViaNetworkApi(host, port, base64, printerForm.lanServerUrl);
      if (result.ok) {
        showStatus(result.message || `Test receipt sent to ${host}:${port}!`);
      } else {
        showStatus(`Network print failed: ${result.error}`, true, 6000);
      }
    } catch (err: any) {
      showStatus('Network print error: ' + err.message, true, 5000);
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="p-3.5 sm:p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-cyan-400" />
            <h3 className="font-bold text-slate-100 text-sm sm:text-base">Store & LAN / ESC/POS Printer Settings</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-slate-950 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('store')}
            className={`flex-1 py-2.5 px-3 sm:px-4 font-bold text-xs flex items-center justify-center gap-2 border-b-2 transition ${
              activeTab === 'store'
                ? 'border-cyan-400 text-cyan-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>Store Header Info</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('printer')}
            className={`flex-1 py-2.5 px-3 sm:px-4 font-bold text-xs flex items-center justify-center gap-2 border-b-2 transition ${
              activeTab === 'printer'
                ? 'border-emerald-400 text-emerald-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Printer className="w-4 h-4" />
            <span>Mobile LAN & Printer</span>
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSaveAll} className="p-3.5 sm:p-6 overflow-y-auto flex-1 space-y-4 touch-momentum">
          {statusMsg && (
            <div
              className={`p-3 rounded-xl border text-xs font-bold flex items-start gap-2 animate-in fade-in ${
                statusMsg.isError
                  ? 'bg-rose-950/80 border-rose-500/50 text-rose-300'
                  : 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
              }`}
            >
              {statusMsg.isError ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="break-words">{statusMsg.text}</span>
            </div>
          )}

          {activeTab === 'store' ? (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-400 mb-1">Store / Business Name *</label>
                <input
                  type="text"
                  required
                  disabled={!isAdmin}
                  value={storeForm.storeName}
                  onChange={(e) => setStoreForm({ ...storeForm, storeName: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 font-bold text-white outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-400 mb-1">Tagline / Subtitle</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={storeForm.storeTagline}
                  onChange={(e) => setStoreForm({ ...storeForm, storeTagline: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 text-slate-200 outline-none disabled:opacity-60"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 mb-1">Address Line 1</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={storeForm.addressLine1}
                    onChange={(e) => setStoreForm({ ...storeForm, addressLine1: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 text-white outline-none disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-400 mb-1">Address Line 2 / City</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={storeForm.addressLine2}
                    onChange={(e) => setStoreForm({ ...storeForm, addressLine2: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 text-white outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 mb-1">Phone Number(s)</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={storeForm.phone}
                    onChange={(e) => setStoreForm({ ...storeForm, phone: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 text-white outline-none font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-400 mb-1">GSTIN Number</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={storeForm.gstin}
                    onChange={(e) => setStoreForm({ ...storeForm, gstin: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 text-amber-300 outline-none font-mono uppercase disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-400 mb-1">Invoice Prefix</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={storeForm.invoicePrefix}
                    onChange={(e) => setStoreForm({ ...storeForm, invoicePrefix: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 text-cyan-300 outline-none font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block font-bold text-amber-400 mb-1">Counter Name / Number *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Counter 1, Counter 2"
                    value={storeForm.counterNo || 'Counter 1'}
                    onChange={(e) => setStoreForm({ ...storeForm, counterNo: e.target.value })}
                    className="w-full bg-slate-950 border border-amber-500/50 focus:border-amber-400 rounded-xl p-2.5 text-amber-300 font-bold outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-400 mb-1">Receipt Footer Message</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={storeForm.receiptFooterNote}
                  onChange={(e) => setStoreForm({ ...storeForm, receiptFooterNote: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl p-2.5 text-white outline-none disabled:opacity-60"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              {/* Mobile Phone LAN Access Banner */}
              <div className="p-3 sm:p-3.5 bg-gradient-to-r from-cyan-950/60 via-slate-900 to-emerald-950/60 rounded-xl border border-cyan-500/40 space-y-2.5">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300 shrink-0">
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-extrabold text-white text-sm flex flex-wrap items-center gap-2">
                        <span>Print from Mobile Phone (Wi-Fi LAN)</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                            lanConnected
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          }`}
                        >
                          {lanConnected ? 'LAN Online' : 'Server Offline'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Connect your phone to the same Wi-Fi and open this URL to bill & print directly:
                      </div>
                    </div>
                  </div>
                  {onRefreshPrinters && (
                    <button
                      type="button"
                      onClick={() => onRefreshPrinters(printerForm.lanServerUrl)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-[11px] flex items-center gap-1 border border-slate-700 shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                {mobileAccessUrl && (
                  <div className="flex items-center justify-between gap-2 bg-slate-950/80 border border-slate-800 rounded-lg px-3 py-2">
                    <code className="font-mono text-xs sm:text-sm font-bold text-cyan-300 break-all">
                      {mobileAccessUrl}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyMobileUrl}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 font-bold text-[11px] flex items-center gap-1 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedUrl ? 'Copied!' : 'Copy'}</span>
                    </button>
                  </div>
                )}

                {lanIps.length > 1 && (
                  <div className="text-[10px] text-slate-400 font-mono">
                    Other detected LAN IPs: {lanIps.slice(1).map((ip) => `http://${ip}:${lanPort || 5000}`).join(' • ')}
                  </div>
                )}

                {isHttpsPage && (
                  <div className="p-2.5 rounded-lg bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[11px]">
                    You are currently viewing this app over HTTPS. Mobile browsers block direct HTTP LAN print requests from HTTPS pages — open the <strong>http://</strong> LAN URL above directly on your phone for instant LAN printing.
                  </div>
                )}
              </div>

              {/* Detected Windows USB Thermal Printer Banner */}
              {detectedPrinter ? (
                <div className="p-3 sm:p-3.5 bg-slate-950/80 rounded-xl border border-emerald-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                      <Printer className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-extrabold text-white text-sm flex flex-wrap items-center gap-2">
                        <span>{detectedPrinter.name}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold border border-emerald-500/40">
                          {detectedPrinter.port || 'USB'}
                        </span>
                        <span className={`text-[10px] font-bold flex items-center gap-1 ${detectedPrinter.offline ? 'text-amber-400' : 'text-emerald-400'}`}>
                          <span className={`w-2 h-2 rounded-full ${detectedPrinter.offline ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'}`}></span>
                          {detectedPrinter.offline ? 'Offline' : 'Ready'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Shared via billing PC over LAN • Mobile phones send receipts here automatically
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPrinterForm({
                        ...printerForm,
                        baudRate: 9600,
                        autoCut: true,
                        openCashDrawer: true,
                        printMode: 'usb',
                        usbPrinterName: detectedPrinter.name
                      });
                      showStatus(`Selected ${detectedPrinter.name} for PC USB / LAN printing!`, false, 3000);
                    }}
                    className="w-full sm:w-auto justify-center px-3 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-lg text-xs transition shadow flex items-center gap-1 shrink-0"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>Use This Printer</span>
                  </button>
                </div>
              ) : (
                <div className="p-3 bg-amber-950/30 rounded-xl border border-amber-500/40 text-amber-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    {lanConnected
                      ? 'No Windows USB printer detected on the server. Connect a USB thermal printer to the PC or use Wi-Fi / LAN IP (Port 9100) mode below.'
                      : 'LAN print server not reached yet. Run "npm start" or "npm run lan" on the billing PC.'}
                  </span>
                </div>
              )}

              {/* Thermal Output Methods */}
              <div className="p-3 sm:p-3.5 bg-slate-950 rounded-xl border border-slate-800 space-y-2.5">
                <label className="block font-bold text-slate-300 text-xs">Choose Thermal Print Mode</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Mode 1: PC USB shared via LAN */}
                  <button
                    type="button"
                    onClick={() => setPrinterForm({ ...printerForm, printMode: 'usb' })}
                    className={`p-3 rounded-xl border font-bold text-left transition ${
                      printerForm.printMode === 'usb'
                        ? 'bg-emerald-950/70 border-emerald-500 text-white shadow-lg shadow-emerald-950/40'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1.5 text-emerald-300">
                      <Zap className="w-3.5 h-3.5" />
                      <span>PC USB / LAN Print Server</span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-normal mt-1">
                      Print from this PC OR any mobile phone on Wi-Fi LAN via the PC&apos;s USB printer (Recommended!)
                    </div>
                  </button>

                  {/* Mode 2: Direct Network IP:9100 */}
                  <button
                    type="button"
                    onClick={() => setPrinterForm({ ...printerForm, printMode: 'network' })}
                    className={`p-3 rounded-xl border font-bold text-left transition ${
                      printerForm.printMode === 'network'
                        ? 'bg-cyan-950/70 border-cyan-500 text-white shadow-lg shadow-cyan-950/40'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1.5 text-cyan-300">
                      <Wifi className="w-3.5 h-3.5" />
                      <span>Wi-Fi / LAN Printer (IP:9100)</span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-normal mt-1">
                      Send ESC/POS receipts to an Ethernet or Wi-Fi thermal printer IP over LAN TCP port 9100
                    </div>
                  </button>

                  {/* Mode 3: Browser 80mm */}
                  <button
                    type="button"
                    onClick={() => setPrinterForm({ ...printerForm, printMode: 'browser' })}
                    className={`p-3 rounded-xl border font-bold text-left transition ${
                      printerForm.printMode === 'browser'
                        ? 'bg-sky-950/70 border-sky-500 text-white shadow-lg shadow-sky-950/40'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1.5 text-sky-300">
                      <Printer className="w-3.5 h-3.5" />
                      <span>Browser 80mm</span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-normal mt-1">
                      Standard browser print dialog preview for 80mm rolls
                    </div>
                  </button>

                  {/* Mode 4: Web Serial */}
                  <button
                    type="button"
                    onClick={() => setPrinterForm({ ...printerForm, printMode: 'serial' })}
                    className={`p-3 rounded-xl border font-bold text-left transition ${
                      printerForm.printMode === 'serial'
                        ? 'bg-purple-950/70 border-purple-500 text-white shadow-lg shadow-purple-950/40'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1.5 text-purple-300">
                      <Cpu className="w-3.5 h-3.5" />
                      <span>Web Serial Port</span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-normal mt-1">
                      For older RS-232 COM cables (Desktop Chrome/Edge only)
                    </div>
                  </button>
                </div>
              </div>

              {/* PC USB / LAN Print Server Settings */}
              {printerForm.printMode === 'usb' && (
                <div className="p-3.5 sm:p-4 bg-slate-950 rounded-xl border border-emerald-500/40 space-y-3 animate-in fade-in">
                  <div>
                    <div className="font-bold text-white text-sm">PC USB Printer Shared Over LAN</div>
                    <div className="text-slate-400 text-[11px]">
                      Mobile phones send raw ESC/POS receipts over Wi-Fi to the billing PC, which prints them immediately.
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-400 mb-1">Target Printer Name</label>
                      {installedPrinters.length > 0 ? (
                        <select
                          value={printerForm.usbPrinterName || detectedPrinter?.name || installedPrinters[0].name}
                          onChange={(e) => setPrinterForm({ ...printerForm, usbPrinterName: e.target.value })}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg p-2 text-white outline-none"
                        >
                          {installedPrinters.map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.name} ({p.port || 'USB'})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          placeholder="TVSE RP3200 Lite"
                          value={printerForm.usbPrinterName || ''}
                          onChange={(e) => setPrinterForm({ ...printerForm, usbPrinterName: e.target.value })}
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg p-2 text-white outline-none"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block font-bold text-slate-400 mb-1">LAN Print Server URL (Optional)</label>
                      <input
                        type="text"
                        placeholder={mobileAccessUrl ? `Auto (${mobileAccessUrl})` : 'Auto (current server)'}
                        value={printerForm.lanServerUrl || ''}
                        onChange={(e) => setPrinterForm({ ...printerForm, lanServerUrl: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg p-2 text-cyan-300 font-mono outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={handleTestLanConnection}
                      className="flex-1 sm:flex-initial justify-center py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-cyan-300 font-bold text-xs flex items-center gap-1.5 border border-slate-700"
                    >
                      {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
                      <span>Test Connection</span>
                    </button>
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={handleUsbTestPrint}
                      className="flex-1 sm:flex-initial justify-center py-2 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow"
                    >
                      {isTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                      <span>Send LAN Test Print</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                    <label className="flex items-center gap-2 font-bold text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printerForm.autoCut}
                        onChange={(e) => setPrinterForm({ ...printerForm, autoCut: e.target.checked })}
                        className="w-4 h-4 text-emerald-500 rounded accent-emerald-500"
                      />
                      <span>Auto-Cut Paper on Print (GS V)</span>
                    </label>
                    <label className="flex items-center gap-2 font-bold text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printerForm.openCashDrawer}
                        onChange={(e) => setPrinterForm({ ...printerForm, openCashDrawer: e.target.checked })}
                        className="w-4 h-4 text-emerald-500 rounded accent-emerald-500"
                      />
                      <span>Kick Cash Drawer Pulse (ESC p)</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Direct Network IP:9100 Settings */}
              {printerForm.printMode === 'network' && (
                <div className="p-3.5 sm:p-4 bg-slate-950 rounded-xl border border-cyan-500/40 space-y-3 animate-in fade-in">
                  <div>
                    <div className="font-bold text-white text-sm">Wi-Fi / Ethernet Thermal Printer (TCP/IP 9100)</div>
                    <div className="text-slate-400 text-[11px]">
                      Prints raw ESC/POS receipts from phone or PC to a LAN-connected thermal printer through the billing server.
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-400 mb-1">Printer LAN IP Address *</label>
                      <input
                        type="text"
                        placeholder="e.g. 192.168.1.200"
                        value={printerForm.networkPrinterHost || ''}
                        onChange={(e) => setPrinterForm({ ...printerForm, networkPrinterHost: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg p-2 text-cyan-300 font-mono outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-400 mb-1">TCP Port</label>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={printerForm.networkPrinterPort || 9100}
                        onChange={(e) =>
                          setPrinterForm({
                            ...printerForm,
                            networkPrinterPort: parseInt(e.target.value, 10) || 9100
                          })
                        }
                        className="w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg p-2 text-white font-mono outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-400 mb-1">LAN Relay Server URL (Optional)</label>
                    <input
                      type="text"
                      placeholder={mobileAccessUrl ? `Auto (${mobileAccessUrl})` : 'Auto (current server)'}
                      value={printerForm.lanServerUrl || ''}
                      onChange={(e) => setPrinterForm({ ...printerForm, lanServerUrl: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg p-2 text-cyan-300 font-mono outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={handleTestLanConnection}
                      className="flex-1 sm:flex-initial justify-center py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-cyan-300 font-bold text-xs flex items-center gap-1.5 border border-slate-700"
                    >
                      {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
                      <span>Test Server</span>
                    </button>
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={handleNetworkTestPrint}
                      className="flex-1 sm:flex-initial justify-center py-2 px-3.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow"
                    >
                      {isTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                      <span>Send Network Test Print</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                    <label className="flex items-center gap-2 font-bold text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printerForm.autoCut}
                        onChange={(e) => setPrinterForm({ ...printerForm, autoCut: e.target.checked })}
                        className="w-4 h-4 text-cyan-500 rounded accent-cyan-500"
                      />
                      <span>Auto-Cut Paper on Print (GS V)</span>
                    </label>
                    <label className="flex items-center gap-2 font-bold text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printerForm.openCashDrawer}
                        onChange={(e) => setPrinterForm({ ...printerForm, openCashDrawer: e.target.checked })}
                        className="w-4 h-4 text-cyan-500 rounded accent-cyan-500"
                      />
                      <span>Kick Cash Drawer Pulse (ESC p)</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Serial Connection Settings */}
              {printerForm.printMode === 'serial' && (
                <div className="p-3.5 sm:p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-4 animate-in fade-in">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-slate-200 text-sm">USB / COM Port Pairing</div>
                      <div className="text-slate-400 text-[11px]">
                        {isWebSerialSupported()
                          ? 'Web Serial API is available.'
                          : 'Web Serial API requires desktop Chrome/Edge browser.'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleConnectPort}
                      className="w-full sm:w-auto justify-center py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1 shadow"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Select Serial Port</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-400 mb-1">Serial Baud Rate</label>
                      <select
                        value={printerForm.baudRate}
                        onChange={(e) => setPrinterForm({ ...printerForm, baudRate: parseInt(e.target.value, 10) })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-white font-mono"
                      >
                        <option value={9600}>9600 Baud (Standard 80mm thermal)</option>
                        <option value={19200}>19200 Baud</option>
                        <option value={38400}>38400 Baud</option>
                        <option value={57600}>57600 Baud</option>
                        <option value={115200}>115200 Baud (High speed serial)</option>
                      </select>
                    </div>

                    <div className="space-y-2 pt-1">
                      <label className="flex items-center gap-2 font-bold text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={printerForm.autoCut}
                          onChange={(e) => setPrinterForm({ ...printerForm, autoCut: e.target.checked })}
                          className="w-4 h-4 text-emerald-500 rounded accent-emerald-500"
                        />
                        <span>Send Auto-Cut Paper Command (0x1D 0x56)</span>
                      </label>
                      <label className="flex items-center gap-2 font-bold text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={printerForm.openCashDrawer}
                          onChange={(e) => setPrinterForm({ ...printerForm, openCashDrawer: e.target.checked })}
                          className="w-4 h-4 text-emerald-500 rounded accent-emerald-500"
                        />
                        <span>Send Cash Drawer Pulse (0x1B 0x70)</span>
                      </label>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={handleTestPrint}
                      className="py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-750 text-cyan-300 font-bold text-xs border border-slate-700 flex items-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Send ESC/POS Test Print</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pt-4 flex flex-wrap sm:flex-nowrap justify-end gap-2.5 sm:gap-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 flex-1 sm:flex-initial text-center justify-center"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-cyan-950 flex-1 sm:flex-initial"
            >
              <Save className="w-4 h-4" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
