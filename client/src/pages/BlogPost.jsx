import { useParams, Link, Navigate } from 'react-router-dom';
import PublicTop from '../components/PublicTop.jsx';
import { getPost } from '../blog/posts.js';
import { useSeo } from '../useSeo.js';

function Block({ block }) {
  if (block.h2) return <h2>{block.h2}</h2>;
  if (block.p) return <p>{block.p}</p>;
  if (block.ul) return <ul>{block.ul.map((li, i) => <li key={i}>{li}</li>)}</ul>;
  return null;
}

export default function BlogPost() {
  const { slug } = useParams();
  const post = getPost(slug);

  useSeo(
    post ? `${post.title} | Betbooks` : 'Betbooks',
    post ? post.description : '',
    post && {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: post.title,
      description: post.description,
      datePublished: post.date,
      author: { '@type': 'Organization', name: 'Betbooks' },
      publisher: { '@type': 'Organization', name: 'Betbooks' },
      mainEntityOfPage: `https://betbooks.co.uk/blog/${post.slug}`,
    }
  );

  if (!post) return <Navigate to="/blog" replace />;

  return (
    <div className="legal-wrap">
      <div className="legal">
        <PublicTop to="/blog" label="All guides" />
        <h1>{post.title}</h1>
        <p className="muted pub-sub">{post.read}</p>

        <div className="legal-body blog-body">
          {post.content.map((b, i) => <Block key={i} block={b} />)}
        </div>

        <div className="blog-cta">
          <div>
            <strong>Keep your own record in Betbooks</strong>
            <p className="muted">It works out your profit, ROI, win rate and units as you log each bet. Free to start.</p>
          </div>
          <Link to="/" className="btn-primary">Get started</Link>
        </div>

        <nav className="legal-foot">
          <Link to="/blog">All guides</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
        </nav>
      </div>
    </div>
  );
}
