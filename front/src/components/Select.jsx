const Select = ({ label, value, onChange, options, error }) => {
  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label className="text-sm font-medium text-gray-700">{label}</label>
      )}
      <select
        value={value}
        onChange={onChange}
        className={`px-4 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500 transition bg-white
          ${error ? "border-red-500" : "border-gray-300"}`}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <span className="text-sm text-red-500">{error}</span>}
    </div>
  );
};

export default Select;