/** Everything the app knows about a currency. Add another currency by adding another of these. */
export interface Denomination { id: string; cents: number; label: string; name: string; plural: string; kind: "bill" | "coin"; mm: number }
export interface Currency { code: string; name: string; model: string; denominations: Denomination[] }

/** Order matters: it is the class order of the model output. */
export const USD: Currency = {
  code: "USD", name: "US dollar", model: "models/cashnet-usd.onnx",
  denominations: [
    { id: "1", cents: 100, label: "$1", name: "one", plural: "ones", kind: "bill", mm: 156 },
    { id: "5", cents: 500, label: "$5", name: "five", plural: "fives", kind: "bill", mm: 156 },
    { id: "10", cents: 1000, label: "$10", name: "ten", plural: "tens", kind: "bill", mm: 156 },
    { id: "20", cents: 2000, label: "$20", name: "twenty", plural: "twenties", kind: "bill", mm: 156 },
    { id: "50", cents: 5000, label: "$50", name: "fifty", plural: "fifties", kind: "bill", mm: 156 },
    { id: "100", cents: 10000, label: "$100", name: "hundred", plural: "hundreds", kind: "bill", mm: 156 },
    { id: "penny", cents: 1, label: "1¢", name: "penny", plural: "pennies", kind: "coin", mm: 19.05 },
    { id: "nickel", cents: 5, label: "5¢", name: "nickel", plural: "nickels", kind: "coin", mm: 21.21 },
    { id: "dime", cents: 10, label: "10¢", name: "dime", plural: "dimes", kind: "coin", mm: 17.91 },
    { id: "quarter", cents: 25, label: "25¢", name: "quarter", plural: "quarters", kind: "coin", mm: 24.26 },
  ],
};
export const CURRENCIES = [USD];
export const DENOMS = USD.denominations;
export const BILL_COUNT = 6;
export const isBill = (c: number) => c < BILL_COUNT;

export function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}
