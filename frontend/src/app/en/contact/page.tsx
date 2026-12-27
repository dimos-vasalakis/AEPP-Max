import { ContactPage, contactMetadata } from "@/components/ContactPage";

export const metadata = contactMetadata("en");

export default function Page() {
  return <ContactPage lang="en" />;
}
