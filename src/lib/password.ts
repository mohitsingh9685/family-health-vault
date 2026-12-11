import bcrypt from "bcryptjs";

export const hashPassword = (password: string) => {
  if (bcrypt.truncates(password)) throw new Error("Password exceeds bcrypt byte limit");
  return bcrypt.hash(password, 12);
};

export const verifyPassword = (password: string, hash: string | null) =>
  !hash || bcrypt.truncates(password) ? Promise.resolve(false) : bcrypt.compare(password, hash);
