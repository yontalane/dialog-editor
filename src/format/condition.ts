/** Where a test's operator is in its text. */
export interface OperatorRange {
  from: number;
  to: number;
}

/** The operator of an `IF:` test: the first one, so the value may contain others. */
export function findVariableOperator(test: string): OperatorRange | null {
  return nextOperator(test, 0);
}

/** The operator of an `IF FUNCTION:` test: the last one, so the parameter may contain others. */
export function findFunctionOperator(test: string): OperatorRange | null {
  let last: OperatorRange | null = null;
  let foundTextOperator = false;
  for (let next = nextOperator(test, 0); next; next = nextOperator(test, next.to)) {
    const isNumeric = test[next.from] === "<" || test[next.from] === ">";
    // After a text operator, a < or > with no number after it is part of the value: "GetStyle = <b>".
    if (isNumeric && foundTextOperator && !isNumber(test.slice(next.to))) continue;
    if (!isNumeric) foundTextOperator = true;
    last = next;
  }
  return last;
}

/** Whether C#'s `float.TryParse` accepts the text, which isn't when JavaScript's `Number` does. */
export function isNumber(text: string): boolean {
  const [, number] = /^[\t-\r ]*(.*?)[\t-\r ]*$/s.exec(text)!;
  if (/^(NaN|-?Infinity)$/.test(number)) return true;
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(number) && Number.isFinite(Math.fround(Number(number)));
}

function nextOperator(text: string, start: number): OperatorRange | null {
  for (let i = start; i < text.length; i++) {
    // Pass over <<name>>, whose > may touch an =. In "<<<name>>", the first < is an operator.
    if (text.startsWith("<<", i) && text[i + 2] !== "<") {
      const close = text.indexOf(">>", i + 2);
      if (close !== -1) {
        i = close + 1;
        continue;
      }
    }
    if ("=!<>".includes(text[i]) && text[i + 1] === "=") return { from: i, to: i + 2 };
    if ("=<>".includes(text[i])) return { from: i, to: i + 1 };
  }
  return null;
}
