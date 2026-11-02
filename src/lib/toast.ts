import { toast } from "sonner";

// Single choke point for CRUD feedback. Every create/update/delete outcome in
// the app speaks through here so the wording, placement (bottom-center), and
// dismiss behaviour stay consistent — see <Toaster/> in components/ui/sonner.
export const notify = {
  success: (message: string) => toast.success(message),
  warning: (message: string) => toast.warning(message),
  error: (message: string) => toast.error(message),
  /** Something to act on now (a patient waiting at a Teleconsultație), with its button; `id` lets the page close it. */
  action: (message: string, action: { label: string; onClick: () => void }, id?: string) =>
    toast(message, { id, action, duration: 30_000, closeButton: true }),
  dismiss: (id: string) => toast.dismiss(id),
};
