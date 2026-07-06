import { toast } from "sonner";

// Single choke point for CRUD feedback. Every create/update/delete outcome in
// the app speaks through here so the wording, placement (bottom-center), and
// dismiss behaviour stay consistent — see <Toaster/> in components/ui/sonner.
export const notify = {
  success: (message: string) => toast.success(message),
  warning: (message: string) => toast.warning(message),
  error: (message: string) => toast.error(message),
};
