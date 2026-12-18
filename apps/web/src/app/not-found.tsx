import Link from "next/link";
import { ErrorScreen, primary, secondary } from "@/components/errors/screen";

export default function NotFound() {
  return (
    <ErrorScreen code="404" title="There's no page here"
      body="The link may be old, or the payment, invoice or customer it pointed to belongs to the other environment. Test and live data never mix."
      actions={<><Link href="/dashboard" className={primary}>Go to the dashboard</Link><Link href="/docs" className={secondary}>API reference</Link></>} />
  );
}
