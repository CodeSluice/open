// DELIBERATELY BAD — dirty frontend fixture.
export default function App() {
  // Vector #69: polling loop with network I/O
  setInterval(() => {
    fetch("/api/data").then((r) => r.json());
  }, 1000);

  // Vector #10: type safety collapse
  const config: any = { retries: 3 };
  const value = something as any;
  return <div>{config.retries}</div>;
}
