import React, { useState } from 'react';
import type { CartLineItem, DiscountType } from '../types/pos';
import { Trash2, Plus, Minus, Tag, Check, Sparkles, ChevronDown, ChevronUp, Percent } from 'lucide-react';

interface BillingTableProps {
  cartItems: CartLineItem[];
  onUpdateQty: (id: string, qty: number) => void;
  onUpdateDiscount: (id: string, discountValue: number, discountType: DiscountType) => void;
  onUpdateGst: (id: string, isGstApplicable: boolean, gstRate: number) => void;
  onRemoveItem: (id: string) => void;
  onOpenBulkDiscount: () => void;
  onOpenQuickAddModal?: () => void;
  onUpdatePrice?: (id: string, newPrice: number) => void;
}

export const BillingTable: React.FC<BillingTableProps> = ({
  cartItems,
  onUpdateQty,
  onUpdateDiscount,
  onUpdateGst,
  onRemoveItem,
  onOpenBulkDiscount,
  onOpenQuickAddModal,
  onUpdatePrice
}) => {
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [tempPrice, setTempPrice] = useState<string>('');
  const [expandedMobileIds, setExpandedMobileIds] = useState<Set<string>>(new Set());

  const toggleMobileDetails = (id: string) => {
    setExpandedMobileIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <div className="flex-1 flex flex-col bg-slate-900 rounded-2xl border border-slate-800 shadow-xl overflow-hidden min-h-[300px] md:min-h-[400px]">
      {/* Table Top Controls Header */}
      <div className="px-3 md:px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-xs md:text-sm font-extrabold tracking-wide text-slate-200 uppercase flex items-center gap-1.5 md:gap-2">
            <span>Bill Items</span>
            <span className="px-2 py-0.5 rounded-full bg-slate-800 text-cyan-400 font-mono text-[11px] md:text-xs font-bold border border-slate-700">
              {cartItems.length} {cartItems.length === 1 ? 'Item' : 'Items'} ({cartItems.reduce((s, i) => s + i.qty, 0)} Pcs)
            </span>
          </h2>
        </div>

        <div className="flex items-center gap-1.5 md:gap-2">
          {onOpenQuickAddModal && (
            <button
              type="button"
              onClick={onOpenQuickAddModal}
              className="flex items-center gap-1 px-2.5 md:px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-bold text-xs transition shadow-sm active:scale-95"
              title="Add new item not in database to bill & price list (F3)"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span className="hidden sm:inline">+ Custom Item</span>
              <span className="sm:hidden">+ Custom</span>
            </button>
          )}

          {cartItems.length > 0 && (
            <button
              onClick={onOpenBulkDiscount}
              className="flex items-center gap-1 px-2.5 md:px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 font-bold text-xs transition shadow-sm active:scale-95"
              title="Apply Flat Discount To All"
            >
              <Tag className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Flat Discount All</span>
              <span className="sm:hidden">Discount</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {cartItems.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-8 text-center text-slate-500 select-none">
          <div className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-slate-850 flex items-center justify-center mb-3 border border-slate-800 text-slate-600 shadow-inner">
            <Sparkles className="w-7 h-7 md:w-8 md:h-8 text-cyan-400/50" />
          </div>
          <p className="text-base font-extrabold text-slate-200">Bill Cart is Empty</p>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mb-4 leading-relaxed">
            Search items above or tap Browse to add items to this customer's bill.
          </p>
          {onOpenQuickAddModal && (
            <button
              type="button"
              onClick={onOpenQuickAddModal}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white font-extrabold text-xs flex items-center gap-2 shadow-lg shadow-cyan-950/50 active:scale-95 transition"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>+ Add New Item Not In Price List</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* MOBILE PHONE CARD VIEW (Shown on < 768px screens) */}
          <div className="md:hidden flex-1 overflow-y-auto p-2.5 space-y-2.5 touch-momentum min-h-0">
            {cartItems.map((item, index) => {
              const isExpanded = expandedMobileIds.has(item.id);

              return (
                <div
                  key={item.id}
                  className="bg-slate-950/90 border border-slate-800 rounded-2xl p-3 shadow-md space-y-2.5 transition"
                >
                  {/* Card Row 1: Code, Category, Item Name, & Remove button */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className="font-mono text-[10px] font-black text-amber-400 bg-slate-900 px-1.5 py-0.5 rounded-md border border-slate-800">
                          #{index + 1} {item.itemCode}
                        </span>
                        {item.category && (
                          <span className="text-[10px] text-slate-400 bg-slate-900/80 px-1.5 py-0.5 rounded-md border border-slate-800 font-semibold">
                            {item.category}
                          </span>
                        )}
                      </div>
                      <div className="font-bold text-xs sm:text-sm text-slate-100 leading-snug break-words">
                        {item.itemName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      className="p-2 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 active:scale-95 transition shrink-0"
                      title="Remove item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Card Row 2: Price (Click to edit) & Stock & Disc/GST Toggle */}
                  <div className="flex items-center justify-between text-xs border-t border-slate-900/80 pt-2">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400 text-[11px] font-bold">Price:</span>
                      {editingPriceId === item.id ? (
                        <div className="flex items-center gap-1">
                          <span className="text-amber-400 font-bold text-xs">₹</span>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            inputMode="decimal"
                            value={tempPrice}
                            onChange={(e) => setTempPrice(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const p = parseFloat(tempPrice);
                                if (!isNaN(p) && p >= 0 && onUpdatePrice) onUpdatePrice(item.id, p);
                                setEditingPriceId(null);
                              } else if (e.key === 'Escape') setEditingPriceId(null);
                            }}
                            autoFocus
                            className="w-20 bg-slate-900 border border-cyan-400 rounded-lg px-2 py-1 font-mono font-bold text-xs text-amber-300 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const p = parseFloat(tempPrice);
                              if (!isNaN(p) && p >= 0 && onUpdatePrice) onUpdatePrice(item.id, p);
                              setEditingPriceId(null);
                            }}
                            className="p-1.5 rounded-lg bg-emerald-600 text-white active:scale-90"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPriceId(item.id);
                            setTempPrice(String(item.mrp));
                          }}
                          className="font-mono font-black text-amber-300 bg-slate-900 hover:bg-slate-800 px-2 py-1 rounded-lg border border-slate-800 flex items-center gap-1 active:scale-95 transition"
                          title="Tap to change price"
                        >
                          <span>₹{item.mrp.toFixed(2)}</span>
                          <span className="text-[9px] text-cyan-400/80 font-sans font-bold">(Edit)</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400 font-mono">
                        Stock: <strong className={item.stockQty < 10 ? 'text-red-400' : 'text-slate-300'}>{item.stockQty}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleMobileDetails(item.id)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition flex items-center gap-1 ${
                          isExpanded || item.lineDiscountAmount > 0 || (item.isGstApplicable && item.lineGstAmount > 0)
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-300'
                        }`}
                      >
                        <span>Disc/Tax</span>
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>

                  {/* Card Expandable Mobile Row: Discount & GST adjustments */}
                  {isExpanded && (
                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800/80 space-y-2 animate-in fade-in duration-150">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        {/* Discount */}
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 mb-1">
                            Item Discount
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              inputMode="decimal"
                              value={item.discountValue}
                              onChange={(e) => onUpdateDiscount(item.id, parseFloat(e.target.value) || 0, item.discountType)}
                              className="w-full bg-slate-950 border border-slate-700 rounded-lg py-1 px-1.5 font-mono font-bold text-xs text-amber-300 text-center outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateDiscount(
                                  item.id,
                                  item.discountValue,
                                  item.discountType === 'percent' ? 'flat' : 'percent'
                                )
                              }
                              className={`px-2 py-1 rounded-lg font-mono text-[11px] font-black border ${
                                item.discountType === 'percent'
                                  ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                                  : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                              }`}
                            >
                              {item.discountType === 'percent' ? '%' : '₹'}
                            </button>
                          </div>
                          {item.lineDiscountAmount > 0 && (
                            <div className="text-[10px] font-mono text-amber-400 mt-0.5">
                              -₹{item.lineDiscountAmount.toFixed(2)}
                            </div>
                          )}
                        </div>

                        {/* GST */}
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 mb-1">
                            GST Tax
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={item.isGstApplicable}
                              onChange={(e) => onUpdateGst(item.id, e.target.checked, item.gstRate)}
                              className="w-4 h-4 rounded bg-slate-950 border-slate-700 text-cyan-500 accent-cyan-500 cursor-pointer"
                            />
                            {item.isGstApplicable ? (
                              <input
                                type="number"
                                min="0"
                                max="100"
                                inputMode="decimal"
                                value={item.gstRate}
                                onChange={(e) => onUpdateGst(item.id, true, parseFloat(e.target.value) || 0)}
                                className="w-14 bg-slate-950 border border-slate-700 rounded-lg py-1 px-1 font-mono font-bold text-xs text-cyan-300 text-center outline-none"
                              />
                            ) : (
                              <span className="text-[10px] text-slate-500 font-mono italic">No GST</span>
                            )}
                          </div>
                          {item.isGstApplicable && item.lineGstAmount > 0 && (
                            <div className="text-[10px] font-mono text-cyan-400 mt-0.5">
                              +₹{item.lineGstAmount.toFixed(2)}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Card Row 3: Big Touch Stepper & Line Total */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-900/80">
                    <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.id, item.qty - 1)}
                        className="w-9 h-9 rounded-lg bg-slate-800 active:bg-slate-700 text-slate-200 font-black flex items-center justify-center text-sm transition active:scale-90"
                        title="Decrease quantity"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        min="1"
                        inputMode="numeric"
                        max={item.stockQty > 0 ? item.stockQty : 9999}
                        value={item.qty}
                        onChange={(e) => onUpdateQty(item.id, parseInt(e.target.value, 10) || 1)}
                        className="w-12 text-center bg-transparent font-mono font-black text-sm text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.id, item.qty + 1)}
                        className="w-9 h-9 rounded-lg bg-slate-800 active:bg-slate-700 text-slate-200 font-black flex items-center justify-center text-sm transition active:scale-90"
                        title="Increase quantity"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="text-right">
                      <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Item Total</div>
                      <div className="font-mono font-black text-lg text-cyan-400">
                        ₹{item.lineGrandTotal.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE VIEW (Shown on >= 768px screens) */}
          <div className="hidden md:block flex-1 overflow-x-auto overflow-y-auto min-h-0">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead className="sticky top-0 bg-slate-950 text-[11px] font-extrabold uppercase tracking-wider text-slate-400 border-b border-slate-800 z-10">
                <tr>
                  <th className="py-2.5 px-3 w-12 text-center">#</th>
                  <th className="py-2.5 px-3 w-24">Code</th>
                  <th className="py-2.5 px-3 min-w-[180px]">Item Description</th>
                  <th className="py-2.5 px-3 w-16 text-center">Stock</th>
                  <th className="py-2.5 px-3 w-24 text-right">Price (₹)</th>
                  <th className="py-2.5 px-3 w-32 text-center">Quantity</th>
                  <th className="py-2.5 px-3 w-36 text-center">Extra Disc</th>
                  <th className="py-2.5 px-3 w-32 text-center">GST Rate (%)</th>
                  <th className="py-2.5 px-3 w-28 text-right">Line Total (₹)</th>
                  <th className="py-2.5 px-2 w-10 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-medium text-xs text-slate-200">
                {cartItems.map((item, index) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-800/40 transition-colors group"
                  >
                    {/* Row index */}
                    <td className="py-2 px-3 text-center text-slate-500 font-mono text-xs font-bold">
                      {index + 1}
                    </td>

                    {/* Item Code */}
                    <td className="py-2 px-3">
                      <span className="font-mono text-xs font-bold text-amber-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800 inline-block">
                        {item.itemCode}
                      </span>
                    </td>

                    {/* Item Name */}
                    <td className="py-2 px-3">
                      <div className="font-semibold text-slate-100 text-xs">{item.itemName}</div>
                    </td>

                    {/* Stock */}
                    <td className="py-2 px-3 text-center">
                      <span className={`font-mono text-[11px] font-bold ${item.stockQty < 10 ? 'text-red-400' : 'text-slate-400'}`}>
                        {item.stockQty}
                      </span>
                    </td>

                    {/* Price (Clickable to edit directly in bill) */}
                    <td className="py-2 px-3 text-right">
                      {editingPriceId === item.id ? (
                        <div className="flex items-center justify-end gap-1">
                          <span className="text-amber-400 font-bold text-xs">₹</span>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            inputMode="decimal"
                            value={tempPrice}
                            onChange={(e) => setTempPrice(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const p = parseFloat(tempPrice);
                                if (!isNaN(p) && p >= 0 && onUpdatePrice) {
                                  onUpdatePrice(item.id, p);
                                }
                                setEditingPriceId(null);
                              } else if (e.key === 'Escape') {
                                setEditingPriceId(null);
                              }
                            }}
                            autoFocus
                            className="w-16 bg-slate-950 border border-cyan-400 rounded px-1 py-0.5 text-right font-mono font-bold text-xs text-amber-300 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const p = parseFloat(tempPrice);
                              if (!isNaN(p) && p >= 0 && onUpdatePrice) {
                                onUpdatePrice(item.id, p);
                              }
                              setEditingPriceId(null);
                            }}
                            className="p-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                            title="Save price for this bill"
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPriceId(item.id);
                            setTempPrice(String(item.mrp));
                          }}
                          className="font-mono font-bold text-amber-300 hover:text-amber-200 hover:underline cursor-pointer group-hover:bg-slate-800/80 px-1.5 py-0.5 rounded transition text-right"
                          title="Click to edit price for this bill"
                        >
                          ₹{item.mrp.toFixed(2)}
                        </button>
                      )}
                    </td>

                    {/* Editable Quantity */}
                    <td className="py-2 px-3">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => onUpdateQty(item.id, item.qty - 1)}
                          className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold flex items-center justify-center border border-slate-700 active:scale-95 transition"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min="1"
                          inputMode="numeric"
                          max={item.stockQty > 0 ? item.stockQty : 9999}
                          value={item.qty}
                          onChange={(e) => onUpdateQty(item.id, parseInt(e.target.value, 10) || 1)}
                          className="w-12 text-center bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded py-1 font-mono font-bold text-xs text-white outline-none"
                        />
                        <button
                          onClick={() => onUpdateQty(item.id, item.qty + 1)}
                          className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold flex items-center justify-center border border-slate-700 active:scale-95 transition"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </td>

                    {/* Per-Item Editable Discount */}
                    <td className="py-2 px-3">
                      <div className="flex items-center justify-center gap-1">
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          inputMode="decimal"
                          value={item.discountValue}
                          onChange={(e) => onUpdateDiscount(item.id, parseFloat(e.target.value) || 0, item.discountType)}
                          className="w-14 text-center bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded py-1 font-mono font-bold text-xs text-amber-300 outline-none"
                        />
                        {/* Type Toggle (% or ₹) */}
                        <button
                          onClick={() =>
                            onUpdateDiscount(
                              item.id,
                              item.discountValue,
                              item.discountType === 'percent' ? 'flat' : 'percent'
                            )
                          }
                          className={`px-1.5 py-1 rounded font-mono text-[11px] font-extrabold flex items-center gap-0.5 border transition ${
                            item.discountType === 'percent'
                              ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                              : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                          }`}
                          title="Toggle % or ₹ Discount"
                        >
                          {item.discountType === 'percent' ? '%' : '₹'}
                        </button>
                      </div>
                      {item.lineDiscountAmount > 0 && (
                        <div className="text-[10px] text-center text-amber-400/80 font-mono mt-0.5">
                          -₹{item.lineDiscountAmount.toFixed(2)} Total
                        </div>
                      )}
                    </td>

                    {/* Per-Item Editable GST */}
                    <td className="py-2 px-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.isGstApplicable}
                            onChange={(e) => onUpdateGst(item.id, e.target.checked, item.gstRate)}
                            className="w-3.5 h-3.5 rounded bg-slate-950 border-slate-700 text-cyan-500 focus:ring-0 cursor-pointer accent-cyan-500"
                          />
                        </label>
                        {item.isGstApplicable ? (
                          <input
                            type="number"
                            min="0"
                            max="100"
                            inputMode="decimal"
                            value={item.gstRate}
                            onChange={(e) => onUpdateGst(item.id, true, parseFloat(e.target.value) || 0)}
                            className="w-12 text-center bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded py-1 font-mono font-bold text-xs text-cyan-300 outline-none"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-500 font-mono italic">No GST</span>
                        )}
                      </div>
                      {item.isGstApplicable && item.lineGstAmount > 0 && (
                        <div className="text-[10px] text-center text-cyan-400/80 font-mono mt-0.5">
                          +₹{item.lineGstAmount.toFixed(2)} Tax
                        </div>
                      )}
                    </td>

                    {/* Line Total */}
                    <td className="py-2 px-3 text-right font-mono font-extrabold text-sm text-cyan-400">
                      ₹{item.lineGrandTotal.toFixed(2)}
                    </td>

                    {/* Remove Row Button */}
                    <td className="py-2 px-2 text-center">
                      <button
                        onClick={() => onRemoveItem(item.id)}
                        className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition"
                        title="Remove Row"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Table Bottom Item Count & Summary Bar */}
      {cartItems.length > 0 && (
        <div className="bg-slate-950 px-3 md:px-4 py-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-300 font-bold shrink-0">
          <div className="flex items-center gap-2 md:gap-3">
            <span className="text-cyan-400">
              Items: <strong className="text-white font-mono text-sm">{cartItems.length}</strong>
            </span>
            <span className="text-slate-600">•</span>
            <span className="text-amber-400">
              Total Qty: <strong className="text-white font-mono text-sm">{cartItems.reduce((s, i) => s + i.qty, 0)} pcs</strong>
            </span>
          </div>
          <div className="font-mono text-slate-400 text-[11px] hidden sm:block">
            Press <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-cyan-300 font-mono text-[10px]">Ctrl+F</kbd> or <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-cyan-300 font-mono text-[10px]">/</kbd> to search more items
          </div>
        </div>
      )}
    </div>
  );
};
export default BillingTable;
