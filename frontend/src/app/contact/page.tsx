import { ContactPage, contactMetadata } from "@/components/ContactPage";

export const metadata = contactMetadata("el");

export default function Page() {
  return <ContactPage lang="el" />;
}
