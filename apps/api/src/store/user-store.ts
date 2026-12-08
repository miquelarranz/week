import type { Theme } from "@week/shared";

export interface User {
  id: string;
  email: string;
  name: string;
  /** IANA zone name. */
  timezone: string;
  theme: Theme;
  createdAt: string;
}

export interface UserSettingsPatch {
  timezone?: string;
  theme?: Theme;
}

export interface NewUser {
  id: string;
  email: string;
  name: string;
}

export interface UserStore {
  /** The user with this email (compared lower-cased), or null. */
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  /** Applies the given settings, leaving the others alone. Null when the user does not exist. */
  updateSettings(id: string, settings: UserSettingsPatch): Promise<User | null>;
  /**
   * The user with this email, created when missing. Safe under concurrent first sign-ins: the
   * email is unique, so one row wins and both callers get it.
   */
  findOrCreate(user: NewUser): Promise<User>;
}
