import { REGEXP_ONLY_DIGITS } from "input-otp";
import { ArrowLeft } from "lucide-react";
import type { FormEvent } from "react";
import { Link } from "wouter";
import { RiderLogo } from "@/components/RiderLogo";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { canResendOtp, formatOtpCountdown } from "@/lib/otp-resend";
import { LegalLinks } from "@/pages/LegalPage";

const LOGO = "/brand/haricartx-logo.png";
const COUNTRY_CODE = "+91";

type Props = {
  authLoading: boolean;
  phone: string;
  otpRequested: boolean;
  otpCode: string;
  otpResendSeconds: number;
  otpSimulated?: boolean;
  phoneVerified: boolean;
  requestPending: boolean;
  confirmPending: boolean;
  errorMessage?: string;
  setPhone: (value: string) => void;
  setOtpCode: (value: string) => void;
  onRequestOtp: () => void;
  onConfirmOtp: () => void;
};

const buttonClass =
  "h-12 w-full rounded-xl bg-gradient-to-b from-[#2fae1f] to-[#1b7f12] text-base font-semibold text-white shadow-md shadow-green-900/20 transition active:scale-[.98] disabled:opacity-50";

export function PhoneLogin(props: Props) {
  const { authLoading, phone, otpRequested, otpCode, otpResendSeconds, otpSimulated, phoneVerified, requestPending, confirmPending, errorMessage, setPhone, setOtpCode, onRequestOtp, onConfirmOtp } = props;

  // The server's local test code is 1234; real SMS codes have 6 digits.
  const otpLength = otpSimulated ? 4 : 6;
  const digits = phone.startsWith(COUNTRY_CODE) ? phone.slice(COUNTRY_CODE.length) : phone;
  const resendEnabled = canResendOtp({ phone, otpRequested, phoneVerified, secondsRemaining: otpResendSeconds, requestPending });
  const canSubmit = otpRequested ? otpCode.length === otpLength && !confirmPending : digits.length === 10 && !requestPending;

  function changeNumber(value: string) {
    let next = value.replace(/\D/g, "");
    // Pasted or autofilled "+91 98765 43210" / "098765 43210"
    if (next.length > 10) next = next.replace(/^(91|0)/, "");
    next = next.slice(0, 10);
    setPhone(next ? COUNTRY_CODE + next : "");
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    if (otpRequested) onConfirmOtp();
    else onRequestOtp();
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-white px-7 text-[#111b12]">
      <div className="h-12 pt-3">
        {otpRequested && !authLoading && (
          // Setting the same number again returns to step 1.
          <button type="button" onClick={() => setPhone(phone)} aria-label="Change mobile number" className="-ml-2 grid h-10 w-10 place-items-center rounded-full text-[#1b7f12]">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
      </div>

      <main className="mx-auto flex w-full max-w-xs flex-1 flex-col items-center pt-[4vh]">
        <img src={LOGO} alt="HariCartX" width={208} height={208} className="h-52 w-52 object-contain" />

        {authLoading ? (
          <p role="status" className="mt-8 text-sm text-gray-500">Opening HariCartX securely…</p>
        ) : (
          <form onSubmit={submit} className="mt-8 flex w-full flex-col items-center">
            {!otpRequested ? (
              <>
                <label htmlFor="login-phone" className="text-base font-semibold">Enter Mobile Number</label>
                <div className="mt-4 flex h-12 w-full items-center gap-2 rounded-xl border border-[#1b7f12]/60 px-4 text-lg font-medium focus-within:ring-2 focus-within:ring-[#2fae1f]/40">
                  <span>{COUNTRY_CODE}</span>
                  <input
                    id="login-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="98765 43210"
                    value={digits.replace(/^(\d{5})(\d)/, "$1 $2")}
                    onChange={event => changeNumber(event.target.value)}
                    className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-gray-300"
                  />
                </div>
              </>
            ) : (
              <>
                <p className="text-base font-semibold">Enter OTP</p>
                <InputOTP
                  maxLength={otpLength}
                  pattern={REGEXP_ONLY_DIGITS}
                  value={otpCode}
                  onChange={setOtpCode}
                  autoFocus
                  autoComplete="one-time-code"
                  aria-label="OTP"
                  containerClassName="mt-4 justify-center"
                >
                  <InputOTPGroup className="gap-2">
                    {Array.from({ length: otpLength }, (_, index) => (
                      <InputOTPSlot key={index} index={index} className="h-12 w-10 rounded-lg border border-gray-300 text-lg font-semibold first:rounded-lg last:rounded-lg data-[active=true]:border-[#2fae1f] data-[active=true]:ring-[#2fae1f]/40" />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
                <button type="button" onClick={onRequestOtp} disabled={!resendEnabled} className="mt-4 text-sm font-semibold text-[#14532d] disabled:text-[#14532d]/70">
                  {resendEnabled ? "Resend OTP" : `Resend OTP (${formatOtpCountdown(otpResendSeconds)})`}
                </button>
                {otpSimulated && <p className="mt-2 text-xs text-gray-500">Test mode: enter 1234.</p>}
              </>
            )}

            <button type="submit" disabled={!canSubmit} className={`${buttonClass} mt-6`}>
              {otpRequested ? (confirmPending ? "Checking OTP…" : "Verify") : requestPending ? "Sending OTP…" : "Continue"}
            </button>
            {errorMessage && <p role="alert" className="mt-3 text-center text-sm text-rose-700">{errorMessage}</p>}
          </form>
        )}
      </main>

      {!authLoading && (
        <footer className="mx-auto w-full max-w-xs space-y-3 pb-5 pt-8 text-center text-xs leading-5 text-gray-500">
          <Link href="/delivery" className="flex items-center justify-center gap-2 font-semibold text-[#14532d]">
            <RiderLogo size={24} /> Delivery Partner? Rider Login
          </Link>
          <p>By continuing, you agree to our <LegalLinks /></p>
        </footer>
      )}
    </div>
  );
}