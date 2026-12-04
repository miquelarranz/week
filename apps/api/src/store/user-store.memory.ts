import type { User, UserStore } from "./user-store";

/** In-memory user store for tests. */
export class MemoryUserStore implements UserStore {
  private users: User[] = [];

  add(user: Omit<User, "createdAt">): User {
    const added = { ...user, email: user.email.toLowerCase(), createdAt: new Date().toISOString() };
    this.users.push(added);
    return added;
  }

  async findByEmail(email: string): Promise<User | null> {
    const found = this.users.find((u) => u.email === email.trim().toLowerCase());
    return found ? { ...found } : null;
  }
}
