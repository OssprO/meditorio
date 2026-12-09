/** A person with an account. In v1, every treatment's patient and creator. */
export interface User {
  readonly id: string;
  /** Trimmed and in lower case (contracts' `emailSchema`). */
  readonly email: string;
  readonly name: string;
  /** IANA zone: FIXED_TIMES doses and «today» are counted in it. */
  readonly timezone: string;
  readonly passwordHash: string;
  readonly createdAt: Date;
}

export type NewUser = Pick<User, 'email' | 'name' | 'timezone' | 'passwordHash'>;

/** A field left undefined stays as it is. */
export interface ProfileChanges {
  readonly name?: string | undefined;
  readonly timezone?: string | undefined;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  /** Null when the email is already registered (also when another request just took it). */
  create(user: NewUser): Promise<User | null>;
  /** Null when there is no such user. */
  update(id: string, changes: ProfileChanges): Promise<User | null>;
  /** Deletes the user and, by cascade, every row that belongs to them. */
  delete(id: string): Promise<void>;
}

export const USER_REPOSITORY = Symbol('UserRepository');
