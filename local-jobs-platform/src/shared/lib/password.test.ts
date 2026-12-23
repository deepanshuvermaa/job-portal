import { describe, expect, it } from 'vitest';
import { passwordProblem } from './password';

describe('passwordProblem', () => {
  it('asks for 8 characters at least and never the mobile number, like the server', () => {
    expect(passwordProblem('chai-42', '9876543210')).toBe('short');
    expect(passwordProblem('pw9876543210', '9876543210')).toBe('phone');
    expect(passwordProblem('chai-stall-42', '9876543210')).toBeNull();
    expect(passwordProblem('chai-stall-42')).toBeNull();
  });
});
