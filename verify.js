'use strict';
const id = new URLSearchParams(location.search).get('id') || '';
const host = document.getElementById('verifyResult');
if (!/^(?:TNHMEF|TNNHMEF)\d+$/i.test(id)) host.textContent = 'சரியான Member ID இல்லை.';
else fetch('/api/verify/' + encodeURIComponent(id)).then(async response => {
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'சரிபார்க்க முடியவில்லை.');
  host.replaceChildren();
  const heading = document.createElement('h2'); heading.textContent = data.active ? 'செயலில் உள்ள உறுப்பினர்' : 'உறுப்பினர் அட்டை தற்போது செயலில் இல்லை';
  const member = document.createElement('p'); member.textContent = 'Member ID: ' + data.memberNumber;
  const name = document.createElement('p'); name.textContent = 'பெயர்: ' + data.name;
  const district = document.createElement('p'); district.textContent = 'மாவட்டம்: ' + data.district;
  host.append(heading, member, name, district);
}).catch(error => { host.textContent = error.message; });
