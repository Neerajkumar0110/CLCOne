import { useRef, useState } from 'react';
import { useProfileContext } from '@/context/profileContext';
import { generate as uniqueId } from 'shortid';
import {
  CameraOutlined,
  EditOutlined,
  LoadingOutlined,
  LockOutlined,
  LogoutOutlined,
} from '@ant-design/icons';
import { Avatar, Button, message } from 'antd';
import { PageHeader } from '@ant-design/pro-layout';
import { useDispatch, useSelector } from 'react-redux';

import { useNavigate } from 'react-router-dom';

import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { updateProfile } from '@/redux/auth/actions';

import useLanguage from '@/locale/useLanguage';
import { getFileUrl } from '@/config/serverApiConfig';

import './ProfileModule.css';

const AdminInfo = ({ config }) => {
  const translate = useLanguage();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const photoInput = useRef(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const { profileContextAction } = useProfileContext();
  const { modal, updatePanel } = profileContextAction;
  const { ENTITY_NAME } = config;
  const currentAdmin = useSelector(selectCurrentAdmin);

  const handlePhotoChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      message.error('Please choose a JPG or PNG image.');
      event.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      message.error('Image must be 5 MB or smaller.');
      event.target.value = '';
      return;
    }

    setPhotoUploading(true);
    try {
      await dispatch(
        updateProfile({
          entity: 'admin/profile',
          jsonData: {
            email: currentAdmin?.email,
            name: currentAdmin?.name,
            surname: currentAdmin?.surname,
            file,
          },
        }),
      );
    } catch (error) {
      console.error('Profile photo upload failed:', error);
      message.error('Could not update profile photo. Please try again.');
    } finally {
      setPhotoUploading(false);
      event.target.value = '';
    }
  };

  return (
    <section className="profile-card">
      <PageHeader
        onBack={() => window.history.back()}
        title={ENTITY_NAME}
        ghost={false}
        className="profile-card__header"
        extra={[
          <Button
            key={`${uniqueId()}`}
            onClick={() => {
              updatePanel.open();
            }}
            type="primary"
            className="profile-card__action profile-card__action--edit"
            icon={<EditOutlined />}
          >
            {translate('Edit')}
          </Button>,
          <Button
            key={`${uniqueId()}`}
            className="profile-card__action profile-card__action--password"
            icon={<LockOutlined />}
            onClick={() => {
              modal.open();
            }}
          >
            {translate('Change Password')}
          </Button>,
        ]}
      />
      <div className="profile-card__body">
        <div className="profile-card__avatar-column">
          <div className="profile-card__avatar-wrap">
            <Avatar
              className="profile-card__avatar"
              src={getFileUrl(currentAdmin?.photo)}
              size={132}
              alt={`${currentAdmin?.name}`}
            >
              {currentAdmin?.name?.charAt(0)?.toUpperCase() || 'U'}
            </Avatar>
            <input
              ref={photoInput}
              className="profile-card__photo-input"
              type="file"
              accept="image/png,image/jpeg"
              onChange={handlePhotoChange}
            />
            <button
              className="profile-card__photo-button"
              type="button"
              aria-label={translate('Change profile photo')}
              title={translate('Change profile photo')}
              disabled={photoUploading}
              onClick={() => photoInput.current?.click()}
            >
              {photoUploading ? <LoadingOutlined /> : <CameraOutlined />}
            </button>
          </div>
        </div>
        <div className="profile-card__details">
          <div className="profile-card__detail">
            <span>{translate('first name')}</span>
            <strong>{currentAdmin?.name || '—'}</strong>
          </div>
          <div className="profile-card__detail">
            <span>{translate('last name')}</span>
            <strong>{currentAdmin?.surname || '—'}</strong>
          </div>
          <div className="profile-card__detail">
            <span>{translate('email')}</span>
            <strong>{currentAdmin?.email || '—'}</strong>
          </div>
          <div className="profile-card__detail">
            <span>{translate('role')}</span>
            <strong>{currentAdmin?.role || '—'}</strong>
          </div>
        </div>
      </div>
      <div className="profile-card__footer">
        <Button
          key={`${uniqueId()}`}
          className="profile-card__logout"
          icon={<LogoutOutlined />}
          onClick={() => navigate('/logout')}
        >
          {translate('Logout')}
        </Button>
      </div>
    </section>
  );
};
export default AdminInfo;
