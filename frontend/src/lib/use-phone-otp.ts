import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { trpc } from "@/lib/trpc";

type Callbacks = {
  onSent: (simulated: boolean) => void;
  onVerified: () => void;
  /** "delivery" = delivery dashboard login: the server only lets in active delivery boys the owner added. */
  purpose?: "resident" | "delivery";
};

/**
 * One OTP API for the login forms. The server sends the SMS through Twilio Verify and checks the
 * code (in local development without Twilio, the test code 1234 works).
 */
export function usePhoneOtp({ onSent, onVerified, purpose = "resident" }: Callbacks) {
  const utils = trpc.useUtils();
  const [simulated, setSimulated] = useState(false);

  const serverRequest = trpc.community.resident.requestOtp.useMutation();
  const serverConfirm = trpc.community.resident.confirmOtp.useMutation();

  const request = useMutation({
    mutationFn: async (phone: string) => {
      const data = await serverRequest.mutateAsync({ phone });
      return Boolean((data as { simulated?: boolean }).simulated);
    },
    onSuccess: isSimulated => {
      setSimulated(isSimulated);
      onSent(isSimulated);
    },
  });

  const confirm = useMutation({
    mutationFn: async ({ phone, code }: { phone: string; code: string }) => serverConfirm.mutateAsync({ phone, code, purpose }),
    onSuccess: () => {
      void utils.auth.me.invalidate();
      onVerified();
    },
  });

  return { request, confirm, simulated };
}