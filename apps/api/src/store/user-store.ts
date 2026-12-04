export interface User {
  id: string;
  email: string;
  name: string;
  /** IANA zone name. */
  timezone: string;
  createdAt: string;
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
  /** Sets the user's timezone. Null when the user does not exist. */
  setTimezone(id: string, timezone: string): Promise<User | null>;
  /**
   * The user with this email, created when missing. Safe under concurrent first sign-ins: the
   * email is unique, so one row wins and both callers get it.
   */
  findOrCreate(user: NewUser): Promise<User>;
}
