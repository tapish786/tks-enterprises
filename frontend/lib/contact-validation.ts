export type ContactFormValues = {
  fullName: string;
  email: string;
  phone: string;
  service: string;
  details: string;
};

export type ContactFieldName = keyof ContactFormValues;
export type ContactFormErrors = Partial<Record<ContactFieldName, string>>;

export const contactServiceOptions = [
  "Web Development",
  "SEO",
  "UI/UX Design",
  "Graphic Design",
  "WordPress Development",
  "Website Maintenance",
  "Other",
] as const;

function fieldError(field: ContactFieldName, value: string): string {
  const cleanValue = value.trim();

  if (!cleanValue) {
    const labels: Record<ContactFieldName, string> = {
      fullName: "Enter your full name.",
      email: "Enter your email address.",
      phone: "Enter a valid phone number.",
      service: "Choose a service to discuss.",
      details: "Add a few details about your project.",
    };
    return labels[field];
  }

  if (field === "fullName" && cleanValue.length < 2) return "Name must be at least 2 characters.";
  if (field === "fullName" && cleanValue.length > 80) return "Name must be 80 characters or fewer.";
  if (field === "email" && cleanValue.length > 320) return "Email must be 320 characters or fewer.";
  if (field === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanValue)) return "Enter a valid email address.";
  if (field === "phone" && (cleanValue.length < 7 || cleanValue.length > 40)) return "Phone must be between 7 and 40 characters.";
  if (field === "service" && !contactServiceOptions.includes(cleanValue as (typeof contactServiceOptions)[number])) return "Choose a valid service.";
  if (field === "details" && cleanValue.length < 10) return "Project details must be at least 10 characters.";
  if (field === "details" && cleanValue.length > 2000) return "Project details must be 2000 characters or fewer.";

  return "";
}

export function validateContactForm(values: ContactFormValues): ContactFormErrors {
  return {
    fullName: fieldError("fullName", values.fullName),
    email: fieldError("email", values.email),
    phone: values.phone.trim() ? fieldError("phone", values.phone) : "",
    service: fieldError("service", values.service),
    details: fieldError("details", values.details),
  };
}

export function toContactRequest(values: ContactFormValues, website?: string) {
  return {
    name: values.fullName.trim(),
    email: values.email.trim(),
    ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
    service: values.service.trim(),
    message: values.details.trim(),
    ...(website ? { website } : {}),
  };
}
