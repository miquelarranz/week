export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface UserStore {
  /** The user with this email (compared lower-cased), or null. */
  findByEmail(email: string): Promise<User | null>;
}
