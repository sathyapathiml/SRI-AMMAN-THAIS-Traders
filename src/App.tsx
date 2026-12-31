import React, { useState, useEffect, useRef, useMemo } from 'react';
import confetti from 'canvas-confetti';
import type { 
  Item, 
  CartLineItem, 
  Invoice, 
  HeldBill, 
  StoreSettings, 
  PrinterConfig, 
  PaymentMode, 
  DiscountType,
  PriceTier,
  PettyExpense,
  User
} from './types/pos';
import { 
  getStoredInventory, 
  saveInventory, 
  getStoredInvoices, 
  saveInvoiceToDB, 
  getNextInvoiceNumber, 
  getStoredHeldBills, 
  saveHeldBillsToDB, 
  getStoredSettings, 
  saveSettingsToDB, 
  getStoredPrinterConfig, 
  savePrinterConfigToDB, 
  resetInventoryToDefault,
  resetStoredInvoices,
  sortInventoryCategoryWise
} from './services/db';
import { calculateCartTotals, createCartItemFromItem, calculateLineItem } from './utils/calculations';
import { printInvoiceViaSerial } from './services/serialPrinter';
import { 
  fetchLanHealth, 
  fetchLanInventory, 
  fetchLanInvoices, 
  postLanInvoice, 
  saveLanInventoryItem, 
  deleteLanInventoryItem, 
  resetLanInventory, 
  fetchLanSettings, 
  saveLanSettings,
  fetchLanExpenses,
  postLanExpense,
  deleteLanExpense,
  resetLanInvoices,
  importLanInventory,
  fetchDetectedPrinters,
  printViaUsbApi,
  printViaNetworkApi,
  type DetectedPrinter,
  type PrintJobResult
} from './services/api';
import { buildEscPosBuffer, bufferToBase64 } from './services/escpos';

import { HeaderBar } from './components/HeaderBar';
import { BillingTable } from './components/BillingTable';
import { CheckoutPanel } from './components/CheckoutPanel';
import { CheckoutModal } from './components/CheckoutModal';
import { PrintReceiptModal } from './components/PrintReceiptModal';
import { BulkDiscountModal } from './components/BulkDiscountModal';
import { HeldBillsModal } from './components/HeldBillsModal';
import { InventoryModal } from './components/InventoryModal';
import { InvoiceHistoryModal } from './components/InvoiceHistoryModal';
import { SettingsModal } from './components/SettingsModal';
import { PettyExpensesModal } from './components/PettyExpensesModal';
import { DayClosingModal } from './components/DayClosingModal';
import { LoginModal } from './components/LoginModal';
import { PrintableReceipt } from './components/PrintableReceipt';
import { QuickAddItemModal } from './components/QuickAddItemModal';

// Default pre-seeded admin profile for sathyapathi555@gmail.com
const DEFAULT_ADMIN: User = {
  id: 'user-admin-default',
  username: 'Sathyapathi (Admin)',
  email: 'sathyapathi555@gmail.com',
  role: 'admin',
  createdAt: new Date().toISOString()
};

// Default pre-seeded worker profile for cashiers on other PCs
const DEFAULT_WORKER: User = {
  id: 'user-worker-default',
  username: 'Counter Cashier',
  email: 'cashier@store.com',
  role: 'worker',
  createdAt: new Date().toISOString()
};

export function App() {
  // Data state
  const [inventory, setInventory] = useState<Item[]>(() => getStoredInventory());
  const [invoices, setInvoices] = useState<Invoice[]>(() => getStoredInvoices());
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [heldBills, setHeldBills] = useState<HeldBill[]>(() => getStoredHeldBills());
  const [settings, setSettings] = useState<StoreSettings>(() => getStoredSettings());
  const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(() => getStoredPrinterConfig());
  const [detectedPrinter, setDetectedPrinter] = useState<DetectedPrinter | null>(null);
  const [installedPrinters, setInstalledPrinters] = useState<DetectedPrinter[]>([]);

  // Direct Admin Access on Main System (localhost), Direct Worker Access on Other Counter PCs
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem('pos_current_user');
      if (saved) return JSON.parse(saved);
      // Main system gets direct Admin access; other LAN/Cloud PCs get direct Worker access
      const isMainSystem = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
      return isMainSystem ? DEFAULT_ADMIN : DEFAULT_WORKER;
    } catch {
      return DEFAULT_ADMIN;
    }
  });
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  // Retail vs Wholesale Mode
  const [priceTier, setPriceTier] = useState<PriceTier>('retail');

  // Overall Bill-Level Discount state
  const [overallDiscountValue, setOverallDiscountValue] = useState<number>(0);
  const [overallDiscountType, setOverallDiscountType] = useState<DiscountType>('flat');

  // Petty Cash Expenses state
  const [expenses, setExpenses] = useState<PettyExpense[]>([]);

  // LAN Server Sync state
  const [lanConnected, setLanConnected] = useState<boolean>(false);
  const [lanIp, setLanIp] = useState<string>('');
  const [lanIps, setLanIps] = useState<string[]>([]);
  const [lanPort, setLanPort] = useState<number>(5000);

  // Active cashier cart state
  const [cartItems, setCartItems] = useState<CartLineItem[]>([]);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [isEstimateMode, setIsEstimateMode] = useState<boolean>(false);

  // Modals state
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isBulkDiscountOpen, setIsBulkDiscountOpen] = useState(false);
  const [isHeldBillsOpen, setIsHeldBillsOpen] = useState(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPettyExpensesOpen, setIsPettyExpensesOpen] = useState(false);
  const [isDayClosingOpen, setIsDayClosingOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [quickAddInitialName, setQuickAddInitialName] = useState('');
  const [quickAddInitialQty, setQuickAddInitialQty] = useState(1);
  const [mobileTab, setMobileTab] = useState<'cart' | 'checkout'>('cart');

  // Active printed invoice state
  const [createdInvoice, setCreatedInvoice] = useState<Invoice | null>(null);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);

  // Input ref for barcode search bar focus shortcut
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Calculated totals with Overall Bill-Level Discount
  const totals = useMemo(
    () => calculateCartTotals(cartItems, overallDiscountValue, overallDiscountType),
    [cartItems, overallDiscountValue, overallDiscountType]
  );

  // Auto-clear toast
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Handle Login Success
  const handleLoginSuccess = (user: User) => {
    setCurrentUser(user);
    try {
      localStorage.setItem('pos_current_user', JSON.stringify(user));
    } catch {}
  };

  // Handle Logout
  const handleLogout = () => {
    setCurrentUser(null);
    try {
      localStorage.removeItem('pos_current_user');
    } catch {}
    setIsLoginModalOpen(true);
  };

  // Periodic LAN Server Health & Multi-Counter Sync
  useEffect(() => {
    const syncWithLanServer = async () => {
      const health = await fetchLanHealth();
      if (health) {
        setLanConnected(true);
        setLanIp(health.lanIp);
        if (Array.isArray(health.lanIps) && health.lanIps.length > 0) {
          setLanIps(health.lanIps);
        }
        if (health.port) {
          setLanPort(Number(health.port));
        }

        const lanInv = await fetchLanInventory();
        if (lanInv) {
          setInventory(lanInv);
          saveInventory(lanInv);
        }

        const lanInvs = await fetchLanInvoices();
        if (lanInvs) {
          setInvoices(lanInvs);
          localStorage.setItem('crackers_pos_invoices_v1', JSON.stringify(lanInvs));
        }

        const lanExps = await fetchLanExpenses();
        if (lanExps) {
          setExpenses(lanExps);
        }

        const lanSet = await fetchLanSettings();
        if (lanSet) {
          setSettings(lanSet);
          saveSettingsToDB(lanSet);
        }
      } else {
        setLanConnected(false);
      }
    };

    syncWithLanServer();
    const timer = setInterval(syncWithLanServer, 4000);
    return () => clearInterval(timer);
  }, []);

  // Detect LAN / Windows USB Printers (on mount, when LAN reconnects, or when server URL changes)
  const refreshPrinters = async (overrideServerUrl?: string) => {
    const res = await fetchDetectedPrinters(overrideServerUrl ?? printerConfig.lanServerUrl);
    setInstalledPrinters(res.printers);
    setDetectedPrinter(res.defaultPrinter);
    if (res.lanIp && !lanIp) {
      setLanIp(res.lanIp);
    }
    if (Array.isArray(res.lanIps) && res.lanIps.length > 0) {
      setLanIps(res.lanIps);
    }
    if (res.port) {
      setLanPort(Number(res.port));
    }
    if (res.defaultPrinter && !printerConfig.usbPrinterName) {
      setPrinterConfig((prev) => ({
        ...prev,
        usbPrinterName: prev.usbPrinterName || res.defaultPrinter?.name || 'TVSE RP3200 Lite'
      }));
    }
  };

  useEffect(() => {
    refreshPrinters();
  }, [lanConnected, printerConfig.lanServerUrl]);

  const handlePrintEscPosBytes = async (escPosBytes: Uint8Array): Promise<PrintJobResult> => {
    const base64 = bufferToBase64(escPosBytes);
    if (printerConfig.printMode === 'network') {
      const host = (printerConfig.networkPrinterHost || '').trim();
      const port = printerConfig.networkPrinterPort || 9100;
      if (!host) {
        const error = 'Set the LAN printer IP address in Settings -> Mobile LAN & Printer.';
        setToast({ message: error, type: 'error' });
        return { ok: false, error };
      }
      const result = await printViaNetworkApi(host, port, base64, printerConfig.lanServerUrl);
      if (result.ok) {
        setToast({ message: result.message || `Receipt sent to LAN printer ${host}:${port}!`, type: 'success' });
      } else {
        setToast({ message: result.error || `Failed sending receipt to ${host}:${port}`, type: 'error' });
      }
      return result;
    }

    const targetPrinter = printerConfig.usbPrinterName || detectedPrinter?.name || 'TVSE RP3200 Lite';
    const result = await printViaUsbApi(targetPrinter, base64, printerConfig.lanServerUrl);
    if (result.ok) {
      setToast({ message: result.message || `Receipt sent to ${targetPrinter} over LAN!`, type: 'success' });
    } else {
      setToast({ message: result.error || `Could not reach LAN print server for ${targetPrinter}.`, type: 'error' });
    }
    return result;
  };

  const handlePrintLan = async (inv: Invoice): Promise<PrintJobResult> => {
    try {
      const escPosBytes = buildEscPosBuffer(inv, settings, printerConfig.autoCut, printerConfig.openCashDrawer);
      return await handlePrintEscPosBytes(escPosBytes);
    } catch (err: any) {
      const error = err?.message || 'Unexpected LAN print error';
      setToast({ message: error, type: 'error' });
      return { ok: false, error };
    }
  };

  // Global Keyboard Shortcuts Listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && document.activeElement?.tagName !== 'INPUT')) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }

      if (e.key === 'F2') {
        e.preventDefault();
        handleNewBill();
      }

      if (e.key === 'F3') {
        e.preventDefault();
        setQuickAddInitialName('');
        setQuickAddInitialQty(1);
        setIsQuickAddOpen(true);
      }

      if (e.key === 'F10' || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        if (cartItems.length > 0) {
          setIsEstimateMode(false);
          setIsCheckoutOpen(true);
        }
      }

      if (e.key === 'F4') {
        e.preventDefault();
        if (cartItems.length > 0) {
          handleHoldBill();
        }
      }

      if (e.key === 'Escape') {
        if (isLoginModalOpen) setIsLoginModalOpen(false);
        else if (isQuickAddOpen) setIsQuickAddOpen(false);
        else if (isReceiptModalOpen) setIsReceiptModalOpen(false);
        else if (isCheckoutOpen) setIsCheckoutOpen(false);
        else if (isBulkDiscountOpen) setIsBulkDiscountOpen(false);
        else if (isHeldBillsOpen) setIsHeldBillsOpen(false);
        else if (isInventoryOpen) setIsInventoryOpen(false);
        else if (isHistoryOpen) setIsHistoryOpen(false);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (isPettyExpensesOpen) setIsPettyExpensesOpen(false);
        else if (isDayClosingOpen) setIsDayClosingOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cartItems, isLoginModalOpen, isQuickAddOpen, isCheckoutOpen, isBulkDiscountOpen, isHeldBillsOpen, isInventoryOpen, isHistoryOpen, isSettingsOpen, isReceiptModalOpen, isPettyExpensesOpen, isDayClosingOpen]);

  // Price Tier Switch Handler
  const handleTogglePriceTier = (newTier: PriceTier) => {
    setPriceTier(newTier);
    // Recalculate existing cart items with new price tier
    setCartItems(prev =>
      prev.map(cartItem => {
        const masterItem = inventory.find(i => i.itemCode === cartItem.itemCode);
        const isWholesale = newTier === 'wholesale' && typeof masterItem?.wholesalePrice === 'number' && masterItem.wholesalePrice > 0;
        const newPrice = isWholesale ? (masterItem?.wholesalePrice ?? cartItem.mrp) : (masterItem?.mrp || cartItem.mrp);
        const discountVal = isWholesale ? 0 : (masterItem?.defaultDiscountValue ?? cartItem.discountValue);

        return calculateLineItem(
          cartItem.itemCode,
          cartItem.itemName,
          newPrice,
          cartItem.qty,
          cartItem.stockQty,
          discountVal,
          cartItem.discountType,
          cartItem.gstRate,
          cartItem.isGstApplicable,
          cartItem.id
        );
      })
    );
  };

  // Auto-dismiss toast
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 2500);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Cart actions
  const handleSelectItem = (item: Item, qty = 1) => {
    const addQty = Math.max(1, qty);
    setCartItems(prevItems => {
      const existingIdx = prevItems.findIndex(i => i.itemCode === item.itemCode);
      if (existingIdx >= 0) {
        const existing = prevItems[existingIdx];
        const newQty = existing.qty + addQty;
        const updated = calculateLineItem(
          existing.itemCode,
          existing.itemName,
          existing.mrp,
          newQty,
          existing.stockQty,
          existing.discountValue,
          existing.discountType,
          existing.gstRate,
          existing.isGstApplicable,
          existing.id
        );
        const newArr = [...prevItems];
        newArr[existingIdx] = updated;
        return newArr;
      } else {
        const newItem = createCartItemFromItem(item, addQty, priceTier);
        return [...prevItems, newItem];
      }
    });
    setToast({ message: `Added ${addQty}x "${item.itemName}" to cart`, type: 'success' });
  };

  const handleSelectMultipleItems = (itemsWithQty: { item: Item; qty: number }[]) => {
    if (!itemsWithQty || itemsWithQty.length === 0) return;
    setCartItems(prevItems => {
      let currentItems = [...prevItems];
      for (const { item, qty } of itemsWithQty) {
        const addQty = Math.max(1, qty || 1);
        const existingIdx = currentItems.findIndex(i => i.itemCode === item.itemCode);
        if (existingIdx >= 0) {
          const existing = currentItems[existingIdx];
          const newQty = existing.qty + addQty;
          currentItems[existingIdx] = calculateLineItem(
            existing.itemCode,
            existing.itemName,
            existing.mrp,
            newQty,
            existing.stockQty,
            existing.discountValue,
            existing.discountType,
            existing.gstRate,
            existing.isGstApplicable,
            existing.id
          );
        } else {
          currentItems.push(createCartItemFromItem(item, addQty, priceTier));
        }
      }
      return currentItems;
    });
    const totalQty = itemsWithQty.reduce((sum, i) => sum + (i.qty || 1), 0);
    setToast({
      message: `Added ${itemsWithQty.length} items (${totalQty} total pcs) to bill!`,
      type: 'success'
    });
  };

  // Add new item not in DB while billing: adds to current bill & updates price list
  const handleAddNewCustomItem = async (data: {
    itemName: string;
    price: number;
    qty: number;
    category?: string;
  }) => {
    const cleanName = data.itemName.trim();
    const cleanPrice = Number(data.price);
    const cleanQty = Math.max(1, data.qty || 1);
    const cleanCat = (data.category || 'General').trim();

    if (!cleanName || isNaN(cleanPrice) || cleanPrice <= 0) return;

    // 1. Calculate next sequential numeric ID and CRK code
    const numericIds = inventory
      .map(i => parseInt(i.id, 10))
      .filter(n => !isNaN(n));
    const maxId = numericIds.length > 0 ? Math.max(...numericIds) : 183;
    const nextId = String(maxId + 1);

    const crkNumbers = inventory
      .map(i => {
        const match = (i.itemCode || '').match(/CRK(\d+)/i);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(n => n > 0);
    const maxCrk = crkNumbers.length > 0 ? Math.max(...crkNumbers) : maxId;
    const nextCode = `CRK${String(maxCrk + 1).padStart(3, '0')}`;

    const newItem: Item = {
      id: nextId,
      itemCode: nextCode,
      itemName: cleanName,
      category: cleanCat,
      mrp: cleanPrice,
      wholesalePrice: cleanPrice,
      defaultDiscountValue: 0,
      defaultDiscountType: 'percent',
      defaultGstRate: 0,
      isGstApplicable: false,
      stockQty: 100
    };

    // 2. Add to active bill immediately
    const cartLine = createCartItemFromItem(newItem, cleanQty, priceTier);
    setCartItems(prev => [...prev, cartLine]);

    // 3. Update local state & localStorage
    const updatedInventory = sortInventoryCategoryWise([...inventory, newItem]);
    setInventory(updatedInventory);
    saveInventory(updatedInventory);

    // 4. Save to backend API, priceListData.cjs & billing.db
    try {
      await saveLanInventoryItem(newItem);
    } catch (e) {
      console.warn('LAN server offline, saved locally to inventory', e);
    }

    setToast({
      message: `Added "${newItem.itemName}" (₹${cleanPrice}) to bill & updated price list!`,
      type: 'success'
    });
  };

  // Update item price directly in bill
  const handleUpdateItemPrice = (itemId: string, newPrice: number) => {
    if (newPrice < 0) return;

    setCartItems(prev =>
      prev.map(item => {
        if (item.id === itemId) {
          return calculateLineItem(
            item.itemCode,
            item.itemName,
            newPrice,
            item.qty,
            item.stockQty,
            item.discountValue,
            item.discountType,
            item.gstRate,
            item.isGstApplicable,
            item.id
          );
        }
        return item;
      })
    );
  };

  const handleUpdateQty = (id: string, qty: number) => {
    if (qty <= 0) {
      handleRemoveItem(id);
      return;
    }
    setCartItems(prev =>
      prev.map(item => {
        if (item.id === id) {
          return calculateLineItem(
            item.itemCode,
            item.itemName,
            item.mrp,
            qty,
            item.stockQty,
            item.discountValue,
            item.discountType,
            item.gstRate,
            item.isGstApplicable,
            item.id
          );
        }
        return item;
      })
    );
  };

  const handleUpdateDiscount = (id: string, discountValue: number, discountType: DiscountType) => {
    setCartItems(prev =>
      prev.map(item => {
        if (item.id === id) {
          return calculateLineItem(
            item.itemCode,
            item.itemName,
            item.mrp,
            item.qty,
            item.stockQty,
            discountValue,
            discountType,
            item.gstRate,
            item.isGstApplicable,
            item.id
          );
        }
        return item;
      })
    );
  };

  const handleUpdateGst = (id: string, isGstApplicable: boolean, gstRate: number) => {
    setCartItems(prev =>
      prev.map(item => {
        if (item.id === id) {
          return calculateLineItem(
            item.itemCode,
            item.itemName,
            item.mrp,
            item.qty,
            item.stockQty,
            item.discountValue,
            item.discountType,
            gstRate,
            isGstApplicable,
            item.id
          );
        }
        return item;
      })
    );
  };

  const handleRemoveItem = (id: string) => {
    setCartItems(prev => prev.filter(i => i.id !== id));
  };

  const handleApplyBulkDiscount = (discountValue: number, discountType: DiscountType) => {
    setCartItems(prev =>
      prev.map(item =>
        calculateLineItem(
          item.itemCode,
          item.itemName,
          item.mrp,
          item.qty,
          item.stockQty,
          discountValue,
          discountType,
          item.gstRate,
          item.isGstApplicable,
          item.id
        )
      )
    );
  };

  const handleNewBill = () => {
    setCartItems([]);
    setCashTendered('');
    setPaymentMode('Cash');
    setOverallDiscountValue(0);
    setOverallDiscountType('flat');
    setIsEstimateMode(false);
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }
  };

  const handleHoldBill = () => {
    if (cartItems.length === 0) return;
    const newHold: HeldBill = {
      id: `hold-${Date.now()}`,
      holdName: `Bill #${heldBills.length + 1} (${cartItems.length} items)`,
      createdAt: new Date().toISOString(),
      items: cartItems
    };
    const updated = [newHold, ...heldBills];
    setHeldBills(updated);
    saveHeldBillsToDB(updated);
    handleNewBill();
  };

  const handleRestoreHeldBill = (bill: HeldBill) => {
    setCartItems(bill.items);
    const updated = heldBills.filter(b => b.id !== bill.id);
    setHeldBills(updated);
    saveHeldBillsToDB(updated);
  };

  const handleDeleteHeldBill = (id: string) => {
    const updated = heldBills.filter(b => b.id !== id);
    setHeldBills(updated);
    saveHeldBillsToDB(updated);
  };

  // Complete Invoice transaction or Print Proforma Estimate
  const handleConfirmInvoice = async (customerName: string, customerPhone: string, isEstimate = false) => {
    const cashNum = parseFloat(cashTendered) || 0;

    const draftInvoice: Partial<Invoice> = {
      id: `inv-${Date.now()}`,
      createdAt: new Date().toISOString(),
      counterNo: settings.counterNo || 'Counter 1',
      customerName: customerName || undefined,
      customerPhone: customerPhone || undefined,
      items: cartItems,
      subtotalMRP: totals.subtotalMRP,
      itemDiscountsTotal: totals.itemDiscountsTotal,
      overallDiscountValue: totals.overallDiscountValue,
      overallDiscountType: totals.overallDiscountType,
      overallDiscountAmount: totals.overallDiscountAmount,
      totalDiscount: totals.totalDiscount,
      taxableAmount: totals.taxableAmount,
      totalCGST: totals.totalCGST,
      totalSGST: totals.totalSGST,
      totalGST: totals.totalGST,
      grandTotal: totals.grandTotal,
      paymentMode,
      cashTendered: paymentMode === 'Cash' ? cashNum : undefined,
      changeReturned: paymentMode === 'Cash' ? Math.max(0, cashNum - totals.grandTotal) : undefined,
      isEstimate
    };

    let finalInvoice: Invoice;

    if (isEstimate) {
      // Proforma Estimate: Do not increment invoice sequence or deduct stock
      finalInvoice = {
        ...draftInvoice,
        invoiceNo: `EST-${Date.now().toString().slice(-6)}`
      } as Invoice;
    } else if (lanConnected) {
      const res = await postLanInvoice(draftInvoice);
      if (res) {
        finalInvoice = res.invoice;
        setInvoices(res.invoices);
        setInventory(res.inventory);
        saveInventory(res.inventory);
      } else {
        const invNo = getNextInvoiceNumber(settings.invoicePrefix);
        finalInvoice = { ...draftInvoice, invoiceNo: invNo } as Invoice;
        const updated = saveInvoiceToDB(finalInvoice);
        setInvoices(updated);
        setInventory(getStoredInventory());
      }
    } else {
      const invNo = getNextInvoiceNumber(settings.invoicePrefix);
      finalInvoice = { ...draftInvoice, invoiceNo: invNo } as Invoice;
      const updated = saveInvoiceToDB(finalInvoice);
      setInvoices(updated);
      setInventory(getStoredInventory());
    }

    setCreatedInvoice(finalInvoice);
    setIsCheckoutOpen(false);
    setIsReceiptModalOpen(true);

    try {
      confetti({ particleCount: 60, spread: 70, origin: { y: 0.6 } });
    } catch {}

    if (printerConfig.printMode === 'usb' || printerConfig.printMode === 'network') {
      await handlePrintLan(finalInvoice);
    } else if (printerConfig.printMode === 'serial') {
      try {
        await printInvoiceViaSerial(finalInvoice, settings, printerConfig);
      } catch (err) {
        console.warn('Serial print fallback to browser modal receipt', err);
        setTimeout(() => window.print(), 250);
      }
    } else if (printerConfig.printMode === 'browser') {
      setTimeout(() => window.print(), 250);
    }

    if (!isEstimate) {
      handleNewBill();
    }
  };

  // Petty Expense actions
  const handleAddExpense = async (expData: Omit<PettyExpense, 'id' | 'createdAt'>) => {
    const newExp: PettyExpense = {
      ...expData,
      id: `exp-${Date.now()}`,
      createdAt: new Date().toISOString(),
      staffName: expData.staffName || currentUser?.username || 'Cashier'
    };
    const updated = [newExp, ...expenses];
    setExpenses(updated);

    if (lanConnected) {
      const lanUpdated = await postLanExpense(newExp);
      if (lanUpdated) setExpenses(lanUpdated);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    const updated = expenses.filter(e => e.id !== id);
    setExpenses(updated);

    if (lanConnected) {
      const lanUpdated = await deleteLanExpense(id);
      if (lanUpdated) setExpenses(lanUpdated);
    }
  };

  // Inventory Save handler
  const handleSaveItem = async (item: Item) => {
    const existingIdx = inventory.findIndex(i => i.id === item.id || i.itemCode === item.itemCode);
    let updated: Item[];
    if (existingIdx >= 0) {
      updated = [...inventory];
      updated[existingIdx] = item;
    } else {
      updated = [item, ...inventory];
    }
    setInventory(updated);
    saveInventory(updated);

    const lanUpdated = await saveLanInventoryItem(item);
    if (lanUpdated) {
      setInventory(lanUpdated);
      saveInventory(lanUpdated);
    }
  };

  const handleDeleteItem = async (id: string) => {
    const updated = inventory.filter(i => i.id !== id && i.itemCode !== id);
    setInventory(updated);
    saveInventory(updated);
    try {
      const lanUpdated = await deleteLanInventoryItem(id);
      if (lanUpdated) {
        setInventory(lanUpdated);
        saveInventory(lanUpdated);
        setToast({ message: 'Item deleted.', type: 'success' });
      } else {
        setToast({ message: 'Failed to delete item on server.', type: 'error' });
      }
    } catch (err) {
      console.error(err);
      setToast({ message: 'Error deleting item.', type: 'error' });
    }
  };

  const handleResetInventory = async () => {
    try {
      const def = resetInventoryToDefault();
      setInventory(def);
      saveInventory(def);

      const lanUpdated = await resetLanInventory();
      if (lanUpdated) {
        setInventory(lanUpdated);
        saveInventory(lanUpdated);
        setToast({ message: 'Inventory reset successfully.', type: 'success' });
      } else {
        setToast({ message: 'Failed to reset inventory on server.', type: 'error' });
      }
    } catch (err) {
      console.error(err);
      setToast({ message: 'Error resetting inventory.', type: 'error' });
    }
  };

  const handleImportInventory = async (items: Item[]) => {
    setInventory(items);
    saveInventory(items);
    try {
      const lanUpdated = await importLanInventory(items);
      if (lanUpdated) {
        setInventory(lanUpdated);
        saveInventory(lanUpdated);
        setToast({ message: 'Inventory imported.', type: 'success' });
      } else {
        setToast({ message: 'Failed to import inventory on server.', type: 'error' });
      }
    } catch (err) {
      console.error(err);
      setToast({ message: 'Error importing inventory.', type: 'error' });
    }
  };

  const handleResetInvoices = async () => {
    try {
      // 1. ALWAYS wipe browser local storage immediately
      const cleared = resetStoredInvoices();
      setInvoices(cleared);

      // 2. Clear backend database server
      const res = await resetLanInvoices();
      if (res) {
        setInvoices(res);
        localStorage.setItem('crackers_pos_invoices_v1', JSON.stringify(res));
        setToast({ message: 'Invoices reset successfully.', type: 'success' });
      } else {
        setToast({ message: 'Failed to reset invoices on server.', type: 'error' });
      }
    } catch (err) {
      console.error(err);
      setToast({ message: 'Error resetting invoices.', type: 'error' });
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 font-sans overflow-hidden select-none">
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed top-4 right-4 z-[9999] p-4 rounded-lg shadow-xl text-white font-bold ${toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'}`}>
          {toast.message}
        </div>
      )}

      {/* Top Header Navbar */}
      <HeaderBar
        inventory={inventory}
        cartItems={cartItems}
        onSelectItem={handleSelectItem}
        onSelectMultipleItems={handleSelectMultipleItems}
        onNewBill={handleNewBill}
        onOpenCheckout={() => {
          setIsEstimateMode(false);
          setIsCheckoutOpen(true);
        }}
        onOpenHeldBills={() => setIsHeldBillsOpen(true)}
        onOpenInventory={() => setIsInventoryOpen(true)}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenPettyExpenses={() => setIsPettyExpensesOpen(true)}
        onOpenDayClosing={() => setIsDayClosingOpen(true)}
        heldBillsCount={heldBills.length}
        printerConnected={Boolean(detectedPrinter)}
        printMode={printerConfig.printMode}
        detectedPrinter={detectedPrinter}
        searchInputRef={searchInputRef}
        lanConnected={lanConnected}
        lanIp={lanIp}
        priceTier={priceTier}
        onTogglePriceTier={handleTogglePriceTier}
        currentUser={currentUser}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
        onLogout={handleLogout}
        onQuickAddNewItem={handleAddNewCustomItem}
        onOpenQuickAddModal={(name, qty) => {
          setQuickAddInitialName(name || '');
          setQuickAddInitialQty(qty || 1);
          setIsQuickAddOpen(true);
        }}
      />

      {/* Mobile Screen Segmented Switcher (Visible on mobile screens) */}
      <div className="lg:hidden px-3 pt-2 pb-1 bg-slate-950 flex items-center gap-2 border-b border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`flex-1 py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition active:scale-95 ${
            mobileTab === 'cart'
              ? 'bg-cyan-500 text-slate-950 shadow-md'
              : 'bg-slate-900 text-slate-400 hover:text-white'
          }`}
        >
          <span>🛒 Cart / Items</span>
          <span className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] font-bold ${mobileTab === 'cart' ? 'bg-slate-950 text-cyan-300' : 'bg-slate-800 text-slate-400'}`}>
            {cartItems.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('checkout')}
          className={`flex-1 py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition active:scale-95 ${
            mobileTab === 'checkout'
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-md'
              : 'bg-slate-900 text-slate-400 hover:text-white'
          }`}
        >
          <span>💳 Pay & Summary</span>
          {totals.grandTotal > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] font-bold ${mobileTab === 'checkout' ? 'bg-slate-950 text-emerald-300' : 'bg-slate-800 text-emerald-400'}`}>
              ₹{Math.round(totals.grandTotal)}
            </span>
          )}
        </button>
      </div>

      {/* Main Split POS View */}
      <main className="flex-1 flex flex-col lg:flex-row gap-4 p-2 md:p-4 min-h-0 overflow-y-auto lg:overflow-hidden pb-16 lg:pb-4 touch-momentum">
        <div className={`flex-1 flex flex-col min-h-0 ${mobileTab === 'cart' ? 'flex' : 'hidden lg:flex'}`}>
          <BillingTable
            cartItems={cartItems}
            onUpdateQty={handleUpdateQty}
            onUpdateDiscount={handleUpdateDiscount}
            onUpdateGst={handleUpdateGst}
            onRemoveItem={handleRemoveItem}
            onOpenBulkDiscount={() => setIsBulkDiscountOpen(true)}
            onOpenQuickAddModal={() => {
              setQuickAddInitialName('');
              setQuickAddInitialQty(1);
              setIsQuickAddOpen(true);
            }}
            onUpdatePrice={handleUpdateItemPrice}
          />
        </div>

        <div className={`lg:w-80 xl:w-96 flex flex-col shrink-0 ${mobileTab === 'checkout' ? 'flex' : 'hidden lg:flex'}`}>
          <CheckoutPanel
            totals={totals}
            paymentMode={paymentMode}
            onSetPaymentMode={setPaymentMode}
            onOpenCheckoutModal={(isEstimate) => {
              setIsEstimateMode(!!isEstimate);
              setIsCheckoutOpen(true);
            }}
            onHoldBill={handleHoldBill}
            onClearCart={handleNewBill}
            cashTendered={cashTendered}
            onSetCashTendered={setCashTendered}
            overallDiscountValue={overallDiscountValue}
            overallDiscountType={overallDiscountType}
            onSetOverallDiscount={(val, type) => {
              setOverallDiscountValue(val);
              setOverallDiscountType(type);
            }}
          />
        </div>
      </main>

      {/* Floating Sticky Mobile Bottom Checkout Bar (only shown on cart tab when items exist) */}
      {cartItems.length > 0 && mobileTab === 'cart' && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 p-3 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 z-40 flex items-center justify-between shadow-2xl animate-in slide-in-from-bottom duration-200 safe-pb">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Total ({totals.totalQty} items)
            </div>
            <div className="text-lg font-black font-mono text-cyan-400">
              ₹{totals.grandTotal.toFixed(2)}
            </div>
          </div>
          <button
            onClick={() => {
              setMobileTab('checkout');
            }}
            className="py-2.5 px-5 bg-gradient-to-r from-cyan-500 to-teal-500 hover:from-cyan-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-cyan-950 flex items-center gap-2 active:scale-95 transition"
          >
            <span>Proceed to Pay</span>
            <span>➔</span>
          </button>
        </div>
      )}

      {/* Modals & Dialogs */}
      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onLoginSuccess={handleLoginSuccess}
        currentUser={currentUser}
      />

      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        totals={totals}
        cartItems={cartItems}
        paymentMode={paymentMode}
        cashTendered={cashTendered}
        settings={settings}
        printerConfig={printerConfig}
        isEstimate={isEstimateMode}
        onConfirmInvoice={handleConfirmInvoice}
      />

      <PrintReceiptModal
        isOpen={isReceiptModalOpen}
        onClose={() => setIsReceiptModalOpen(false)}
        invoice={createdInvoice}
        settings={settings}
        printerConfig={printerConfig}
        detectedPrinter={detectedPrinter}
        onPrintLan={createdInvoice ? () => handlePrintLan(createdInvoice) : undefined}
        onPrintSerial={
          printerConfig.printMode === 'serial' && createdInvoice
            ? () => printInvoiceViaSerial(createdInvoice, settings, printerConfig)
            : undefined
        }
      />

      <BulkDiscountModal
        isOpen={isBulkDiscountOpen}
        onClose={() => setIsBulkDiscountOpen(false)}
        onApplyBulkDiscount={handleApplyBulkDiscount}
      />

      <QuickAddItemModal
        isOpen={isQuickAddOpen}
        onClose={() => setIsQuickAddOpen(false)}
        onAddAndSave={handleAddNewCustomItem}
        existingCategories={Array.from(new Set(inventory.map(i => i.category || 'General')))}
        initialName={quickAddInitialName}
        initialQty={quickAddInitialQty}
      />

      <HeldBillsModal
        isOpen={isHeldBillsOpen}
        onClose={() => setIsHeldBillsOpen(false)}
        heldBills={heldBills}
        onRestoreBill={handleRestoreHeldBill}
        onDeleteHeldBill={handleDeleteHeldBill}
      />

      <InventoryModal
        isOpen={isInventoryOpen}
        onClose={() => setIsInventoryOpen(false)}
        inventory={inventory}
        onSaveItem={handleSaveItem}
        onDeleteItem={handleDeleteItem}
        onResetInventory={handleResetInventory}
        onImportInventory={handleImportInventory}
        currentUser={currentUser}
      />

      <InvoiceHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        invoices={invoices}
        settings={settings}
        onSelectInvoiceToPrint={(inv) => {
          setCreatedInvoice(inv);
          setIsReceiptModalOpen(true);
        }}
        currentUser={currentUser}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
        onResetInvoices={handleResetInvoices}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onSaveSettings={(s) => {
          setSettings(s);
          saveSettingsToDB(s);
          if (lanConnected) saveLanSettings(s);
        }}
        printerConfig={printerConfig}
        onSavePrinterConfig={(c) => {
          setPrinterConfig(c);
          savePrinterConfigToDB(c);
          refreshPrinters(c.lanServerUrl);
        }}
        currentUser={currentUser}
        detectedPrinter={detectedPrinter}
        installedPrinters={installedPrinters}
        lanConnected={lanConnected}
        lanIp={lanIp}
        lanIps={lanIps}
        lanPort={lanPort}
        onRefreshPrinters={refreshPrinters}
      />

      <PettyExpensesModal
        isOpen={isPettyExpensesOpen}
        onClose={() => setIsPettyExpensesOpen(false)}
        expenses={expenses}
        onAddExpense={handleAddExpense}
        onDeleteExpense={handleDeleteExpense}
      />

      <DayClosingModal
        isOpen={isDayClosingOpen}
        onClose={() => setIsDayClosingOpen(false)}
        invoices={invoices}
        expenses={expenses}
        settings={settings}
        printerConfig={printerConfig}
        currentUser={currentUser}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
        onPrintEscPos={handlePrintEscPosBytes}
      />

      {/* Global 80mm Thermal Printable Receipt (Used by window.print() on Cloud & Local) */}
      <PrintableReceipt invoice={createdInvoice} settings={settings} />
    </div>
  );
}

export default App;
