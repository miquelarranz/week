import { DEFAULT_TIMEZONE } from "@week/core";
import { DEFAULT_THEME } from "@week/shared";
import { StoreUnavailableError } from "./task-store";
import type { NewUser, User, UserSettingsPatch, UserStore } from "./user-store";

/** In-memory user store for tests. `setAvailable(false)` simulates the database being down. */
export class MemoryUserStore implements UserStore {
  private users: User[] = [];
  private available = true;

  setAvailable(available: boolean): void {
    this.available = available;
  }

  private assertAvailable(): void {
    if (!this.available) throw new StoreUnavailableError("memory store marked unavailable");
  }

  /** Number of rows, to check that a refused sign-in created nothing. */
  get size(): number {
    return this.users.length;
  }

  add(user: NewUser): User {
    const added = {
      timezone: DEFAULT_TIMEZONE,
      theme: DEFAULT_THEME,
      ...user,
      email: user.email.toLowerCase(),
      createdAt: new Date().toISOString(),
    };
    this.users.push(added);
    return added;
  }

  async findByEmail(email: string): Promise<User | null> {
    this.assertAvailable();
    const found = this.users.find((u) => u.email === email.trim().toLowerCase());
    return found ? { ...found } : null;
  }

  async findById(id: string): Promise<User | null> {
    this.assertAvailable();
    const found = this.users.find((u) => u.id === id);
    return found ? { ...found } : null;
  }

  async updateSettings(id: string, settings: UserSettingsPatch): Promise<User | null> {
    this.assertAvailable();
    const found = this.users.find((u) => u.id === id);
    if (!found) return null;
    if (settings.timezone !== undefined) found.timezone = settings.timezone;
    if (settings.theme !== undefined) found.theme = settings.theme;
    return { ...found };
  }

  async findOrCreate(user: NewUser): Promise<User> {
    return (await this.findByEmail(user.email)) ?? { ...this.add(user) };
  }
}
