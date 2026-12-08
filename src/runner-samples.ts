export const runnerSamples: Readonly<Partial<Record<string, string>>> = {
  "php-runner": `<?php
$scores = [3, 5, 8, 12];

echo 'PHP ', PHP_VERSION, PHP_EOL;
echo 'Sum: ', array_sum($scores), PHP_EOL;
`,
  "rust-runner": `fn main() {
    let scores = [3, 5, 8, 12];
    let total: i32 = scores.iter().sum();

    println!("Sum: {total}");
}
`,
  "node-runner": `const scores: number[] = [3, 5, 8, 12];
const total = scores.reduce((sum, score) => sum + score, 0);

console.log(\`Node \${process.version}\`);
console.log(\`Sum: \${total}\`);
`,
};
