// Keep internal phone profile references out of customer and management views.
export function displayContact(contact: string) {
  const mobile = /^mobile:(\d{4}):/.exec(contact);
  return mobile ? "Mobile •••• " + mobile[1] : contact;
}
