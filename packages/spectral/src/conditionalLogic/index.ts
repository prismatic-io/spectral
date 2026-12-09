import { isAfter, isBefore, isEqual as isDateEqual, isValid, parse, parseISO } from "date-fns";
import _isEqual from "lodash/isEqual";
import _isEqualWith from "lodash/isEqualWith";
import util from "../util";
import {
  BinaryOperator,
  BooleanOperator,
  type ConditionalExpression,
  type TermExpression,
  UnaryOperator,
} from "./types";

export type ValidationResult = [boolean] | [boolean, string];

export const validate = (expression: ConditionalExpression): ValidationResult => {
  if (!Array.isArray(expression)) {
    return [false, `Invalid expression syntax: '${expression}'`];
  }
  const [operator] = expression;

  if (operator in BooleanOperator) {
    if (operator === BooleanOperator.and || operator === BooleanOperator.or) {
      const [, ...predicates] = expression;

      return predicates.reduce(
        (previous, current) => {
          const [valid, error] = validate(current);

          if (!valid) {
            return [valid, [previous[1], error].filter(Boolean).join(", ")];
          }

          return previous;
        },
        [true] as ValidationResult,
      );
    }

    return [false, `Invalid expression syntax: '${expression}'`];
  } else if (operator in UnaryOperator || operator in BinaryOperator) {
    return [true];
  }

  return [false, `Invalid expression syntax: '${expression}'`];
};

/** Convert stringified objects/values back to their native value, all other
 *  values just pass through unaltered. */
export const parseValue = (value: unknown) => {
  try {
    return typeof value === "string" ? JSON.parse(value) : value;
  } catch {
    return value;
  }
};

export const contains = (container: unknown, containee: unknown): boolean => {
  if (typeof container === "string") {
    // Substring check.
    // NOTE: JS is real fast and loose with types here, happily returning true
    // for things like "123".includes(1), but we have to lie to TS.
    return container.includes(`${containee}`);
  }
  if (typeof container === "object" && container !== null) {
    if (Array.isArray(container)) {
      // Array member check.
      return container.includes(containee) || container.includes(parseValue(containee));
    }
    // Object attribute check (set membership).
    return Object.hasOwn(container, `${containee}`);
  }

  throw new Error("Invalid arguments set to 'contains'.");
};

export const parseDate = (value: unknown): Date => {
  if (value instanceof Date && isValid(value)) {
    return value;
  }

  if (typeof value === "number") {
    return new Date(value);
  }

  if (typeof value === "string") {
    const dateFormats = ["yyyy", "yyyy-MM-dd"];
    for (const format of dateFormats) {
      const parsed = parse(value, format, 0);
      if (isValid(parsed)) {
        return parsed;
      }
    }

    const isoParsed = parseISO(value);
    if (isValid(isoParsed)) {
      return isoParsed;
    }
  }

  throw new Error("Invalid argument type");
};

export const isEqual = (left: unknown, right: unknown): boolean =>
  left == right ||
  _isEqualWith(left, right, (objectA, objectB) => {
    if (typeof objectA === "object" || typeof objectB === "object") {
      /**
       * `undefined` will fall back to the default isEqual behavior.
       * @see -> (https://lodash.com/docs/4.17.15#isEqualWith)
       */
      return undefined;
    }

    return objectA == objectB;
  });

export const isDeepEqual = (left: unknown, right: unknown): boolean => {
  return _isEqual(left, right);
};

const TRUE_VALUES = ["t", "true", "y", "yes"];
const FALSE_VALUES = ["f", "false", "n", "no"];

/** Evaluate a term the way the `isTrue` operator does. "t", "true", "y" and "yes"
 *  are true and "f", "false", "n" and "no" are false, in any case. Every other
 *  term is as true as its parsed value is truthy. */
export const evaluatesTrue = (value: unknown): boolean => {
  const parsed = parseValue(value);
  if (typeof parsed === "string") {
    const lowerValue = parsed.toLowerCase();
    if (TRUE_VALUES.includes(lowerValue)) {
      return true;
    } else if (FALSE_VALUES.includes(lowerValue)) {
      return false;
    }
  }
  return !!parsed;
};

/** Evaluate a term the way the `isFalse` operator does, as the opposite of `evaluatesTrue`. */
export const evaluatesFalse = (value: unknown): boolean => !evaluatesTrue(value);

export const evaluatesNull = (value: unknown): boolean => {
  const nullValues: Array<unknown> = [undefined, null, 0, Number.NaN, false, ""];
  return nullValues.includes(value);
};

export const evaluatesEmpty = (value: string | Array<unknown>): boolean => {
  if (Array.isArray(value)) {
    return value.length === 0;
  }

  if (typeof value === "string") {
    return value.length === 0;
  }

  throw new Error("Please provide an array or string");
};

export const evaluatesNotEmpty = (value: string | Array<unknown>): boolean => {
  if (Array.isArray(value)) {
    return value.length > 0;
  }

  if (typeof value === "string") {
    return value.length > 0;
  }

  throw new Error("Please provide an array or string");
};

export const dateIsAfter = (left: unknown, right: unknown): boolean => {
  return isAfter(util.types.toDate(left), util.types.toDate(right));
};

export const dateIsBefore = (left: unknown, right: unknown): boolean => {
  return isBefore(util.types.toDate(left), util.types.toDate(right));
};

export const dateIsEqual = (left: unknown, right: unknown): boolean => {
  return isDateEqual(util.types.toDate(left), util.types.toDate(right));
};

export const evaluate = (expression: ConditionalExpression): boolean => {
  const [valid, message] = validate(expression);
  if (!valid) {
    throw new Error(message);
  }

  const [operator] = expression;

  if (operator in BooleanOperator) {
    const predicates = expression.slice(1) as ConditionalExpression[];

    switch (operator) {
      case BooleanOperator.and:
        for (const predicate of predicates) {
          if (!evaluate(predicate)) return false;
        }
        return true;
      case BooleanOperator.or:
        for (const predicate of predicates) {
          if (evaluate(predicate)) return true;
        }
        return false;
      default:
        throw new Error(`Invalid operator: '${operator}'`);
    }
  } else if (operator in UnaryOperator) {
    const [, leftTerm] = expression as TermExpression;
    const left = parseValue(leftTerm);
    // attempt to compare
    try {
      switch (operator) {
        // evaluatesTrue and evaluatesFalse parse the term themselves, so they get leftTerm
        case UnaryOperator.isTrue:
          return evaluatesTrue(leftTerm);
        case UnaryOperator.isFalse:
          return evaluatesFalse(leftTerm);
        case UnaryOperator.doesNotExist:
          return evaluatesNull(left);
        case UnaryOperator.exists:
          return !evaluatesNull(left);
        case UnaryOperator.isEmpty:
          if (Array.isArray(left)) {
            return evaluatesEmpty(left);
          }

          // leftTerm is used here, since "123" would be cast to 123 and would not be a string
          if (typeof leftTerm === "string") {
            return evaluatesEmpty(leftTerm);
          }

          throw new Error("Please provide an array or string");
        case UnaryOperator.isNotEmpty:
          if (Array.isArray(left)) {
            return left.length > 0;
          }
          if (typeof leftTerm === "string") {
            return leftTerm.length > 0;
          }
          throw new Error("Please provide an array or string");
        default:
          throw new Error(`Invalid operator: '${operator}'`);
      }
    } catch (error) {
      throw new Error(`Incompatible comparison arguments, ${error}`);
    }
  } else {
    const [, leftTerm, rightTerm] = expression as TermExpression;
    let left: any = null;
    let right: any = null;
    // attempt to convert numeric, array, or object strings as json to native objects,
    // otherwise fall back to original value
    if (
      operator in
      [BinaryOperator.dateTimeAfter, BinaryOperator.dateTimeBefore, BinaryOperator.dateTimeSame]
    ) {
      left = parseDate(leftTerm);
      right = parseDate(rightTerm);
    } else {
      left = parseValue(leftTerm);
      right = parseValue(rightTerm);
    }

    // attempt to compare
    try {
      switch (operator) {
        case BinaryOperator.equal:
          return isEqual(left, right);
        case BinaryOperator.notEqual:
          return !isEqual(left, right);
        case BinaryOperator.greaterThan:
          return left > right;
        case BinaryOperator.greaterThanOrEqual:
          return left >= right;
        case BinaryOperator.lessThan:
          return left < right;
        case BinaryOperator.lessThanOrEqual:
          return left <= right;
        case BinaryOperator.in:
          return contains(right, leftTerm);
        case BinaryOperator.notIn:
          return !contains(right, leftTerm);
        case BinaryOperator.exactlyMatches:
          return left === right || isDeepEqual(left, right);
        case BinaryOperator.doesNotExactlyMatch:
          return !(left === right || isDeepEqual(left, right));
        case BinaryOperator.startsWith:
          return `${right}`.startsWith(`${left}`);
        case BinaryOperator.doesNotStartWith:
          return !`${right}`.startsWith(`${left}`);
        case BinaryOperator.endsWith:
          return `${right}`.endsWith(`${left}`);
        case BinaryOperator.doesNotEndWith:
          return !`${right}`.endsWith(`${left}`);
        case BinaryOperator.dateTimeAfter:
          return dateIsAfter(util.types.toDate(left), util.types.toDate(right));
        case BinaryOperator.dateTimeBefore:
          return dateIsBefore(util.types.toDate(left), util.types.toDate(right));
        case BinaryOperator.dateTimeSame:
          return dateIsEqual(util.types.toDate(left), util.types.toDate(right));
        default:
          throw new Error(`Invalid operator: '${operator}'`);
      }
    } catch (error) {
      throw new Error(`Incompatible comparison arguments, ${error}`);
    }
  }
};

export * from "./types";
